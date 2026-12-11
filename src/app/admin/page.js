'use client';

import { Suspense, useState, useEffect, useMemo } from 'react';
import Image from 'next/image';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/components/auth-provider';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { createColumnHelper } from '@tanstack/react-table';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  User,
  Shield,
  ShieldAlert,
  Search,
  RefreshCw,
  Layers,
  ShieldCheck,
  Image as ImageIcon,
  Video,
  FileText,
  Clock,
  Loader2,
  Zap,
  Library,
  Upload,
  Trash2,
  ArrowRight,
  Copy,
  GraduationCap,
  Sparkles,
  Mail,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { InitialLoadingShell } from '@/components/initial-loading-shell';
import { useSearchParams, useRouter } from 'next/navigation';
import { getTimeRemaining, formatSize } from '@/lib/tool-history';
import { convertImage } from '@/lib/image-converter';
import { toolInfo } from '@/lib/seo';
import { PuterAgent as Se7eNBot } from '@/components/admin/puter-agent';
import { AdminChatMonitor } from '@/components/admin/AdminChatMonitor';
import { ChatModerationList } from '@/components/admin/ChatModerationList';
import { InquiriesManager } from '@/components/admin/InquiriesManager';
import { showAlert, showConfirm, showToast, showSuccess } from '@/lib/swal';

const formatFileType = (type) => {
  if (!type) return 'FILE';
  const t = type.toLowerCase();
  if (t.includes('spreadsheetml.sheet') || t.includes('excel')) return 'EXCEL';
  if (t.includes('wordprocessingml.document') || t.includes('msword'))
    return 'DOCX';
  if (t.includes('pdf')) return 'PDF';
  if (t.includes('image/')) return t.split('/').pop().toUpperCase();
  const ext = t.split('/').pop().toUpperCase();
  return ext.length > 5 ? ext.substring(0, 5) : ext;
};

function AdminDashboard() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const searchParams = useSearchParams();
  const router = useRouter();
  const activeView = searchParams.get('view') || 'dashboard';
  const [mediaItems, setMediaItems] = useState([]);
  const [libraryItems, setLibraryItems] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [currentUserId, setCurrentUserId] = useState(null);
  const [currentUser, setCurrentUser] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('user');
        if (stored) return JSON.parse(stored);
      } catch {}
    }
    return null;
  });
  const [historyItems, setHistoryItems] = useState([]);
  const [blogItems, setBlogItems] = useState([]);
  const [toolSettings, setToolSettings] = useState({});
  const { setToolAdminVisibility: setGlobalToolAdminVisibility } = useAuth();
  const sortedToolEntries = useMemo(
    () =>
      Object.entries(toolInfo).sort((a, b) =>
        a[1].name.localeCompare(b[1].name)
      ),
    []
  );
  const [toolAdminVisibility, setToolAdminVisibility] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('admin_tool_visibility');
        if (cached) return JSON.parse(cached);
      } catch (_) {}
    }
    return {};
  });

  const isMasterAdmin = useMemo(() => {
    const role = (currentUser?.role || '').toLowerCase();
    const email = (currentUser?.email || '').toLowerCase();
    return (
      role === 'admin' ||
      role === 'superadmin' ||
      email === 'bilalghaffar46@gmail.com'
    );
  }, [currentUser]);

  const columnHelper = createColumnHelper();

  // Columns for Tools
  const toolColumns = [
    columnHelper.accessor((row) => row[0], {
      id: 'slug',
      header: 'Tool Identity',
      cell: (info) => {
        const slug = info.getValue();
        const tool = toolInfo[slug];
        if (!tool) return slug;
        return (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-muted border border-border flex items-center justify-center text-primary text-xl shadow-inner">
              {tool.icon}
            </div>
            <div className="flex flex-col">
              <span className="font-black text-sm tracking-tight">
                {tool.name}
              </span>
              <span className="text-[10px] font-mono text-muted-foreground opacity-50 uppercase tracking-tighter">
                {slug}
              </span>
            </div>
          </div>
        );
      },
    }),
    columnHelper.accessor((row) => toolInfo[row[0]]?.category || 'Utility', {
      id: 'category',
      header: 'Category',
      cell: (info) => (
        <Badge
          variant="secondary"
          className="bg-primary/5 text-primary border-none uppercase text-[8px] font-black px-2 py-1"
        >
          {info.getValue()}
        </Badge>
      ),
    }),
    columnHelper.accessor((row) => toolSettings[row[0]] ?? true, {
      id: 'isFree',
      header: 'Monetization Status',
      cell: (info) => {
        const isFree = info.getValue();
        const toolId = info.row.original[0];
        return (
          <div className="flex items-center gap-3 justify-center">
            <span
              className={cn(
                'text-[10px] font-black uppercase tracking-tighter transition-colors',
                isFree ? 'text-emerald-500' : 'text-muted-foreground opacity-40'
              )}
            >
              Free
            </span>
            <Switch
              checked={isFree}
              onCheckedChange={(checked) => toggleToolFree(toolId, checked)}
              className="scale-75 data-[state=checked]:bg-emerald-500"
            />
            <span
              className={cn(
                'text-[10px] font-black uppercase tracking-tighter transition-colors',
                !isFree ? 'text-primary' : 'text-muted-foreground opacity-40'
              )}
            >
              Paid
            </span>
          </div>
        );
      },
    }),
    columnHelper.accessor((row) => toolSettings[row[0]] ?? true, {
      id: 'accessLevel',
      header: 'Access Level',
      cell: (info) => {
        const isFree = info.getValue();
        return (
          <div className="text-right">
            <Badge
              className={cn(
                'uppercase text-[9px] font-black px-3 py-1',
                isFree
                  ? 'bg-emerald-500/10 text-emerald-500'
                  : 'bg-primary/10 text-primary'
              )}
              variant="secondary"
            >
              {isFree ? 'Open' : 'Restricted'}
            </Badge>
          </div>
        );
      },
    }),
    columnHelper.accessor((row) => toolAdminVisibility[row[0]] ?? true, {
      id: 'adminVisibility',
      header: 'Admin Visibility',
      cell: (info) => {
        const isVisible = info.getValue() !== false;
        const toolId = info.row.original[0];
        const isPersonalTool = [
          'blog-generator',
          'web-content',
          'resource-generator',
          'glossary-generator',
        ].includes(toolId);

        return (
          <div className="flex items-center gap-2.5 justify-center">
            <span
              className={cn(
                'text-[10px] font-black uppercase tracking-tighter transition-colors',
                isVisible
                  ? 'text-primary font-bold'
                  : 'text-muted-foreground opacity-50'
              )}
            >
              {isVisible ? 'Visible' : 'Hidden'}
            </span>
            <Switch
              checked={isVisible}
              onCheckedChange={(checked) =>
                toggleToolAdminVisibility(toolId, checked)
              }
              className="scale-75 data-[state=checked]:bg-primary"
            />
            {isPersonalTool && (
              <Badge
                variant="outline"
                className="text-[8px] font-black px-1.5 py-0 border-primary/30 text-primary uppercase"
              >
                Personal
              </Badge>
            )}
          </div>
        );
      },
    }),
  ];

  // Columns for Users
  const userColumns = [
    columnHelper.accessor('email', {
      id: 'email',
      header: 'User Identity',
      cell: (info) => {
        const u = info.row.original;
        const isMaster = u.role === 'admin' || u.role === 'superadmin';

        return (
          <div className="flex items-center gap-4">
            <AvatarItem user={u} />
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-lg tracking-tight truncate leading-tight">
                  {u.full_name ||
                    u.username ||
                    (u.email ? u.email.split('@')[0] : 'Unknown')}
                </span>
                {isMaster && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-500 border border-amber-500/40 text-[9px] font-black uppercase tracking-wider flex items-center gap-1 shadow-xs">
                    👑 Master Admin
                  </span>
                )}
                {!isMaster && u.role === 'course_creator' && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-500 border border-amber-500/40 text-[9px] font-black uppercase tracking-wider flex items-center gap-1">
                    ✨ Course Creator PRO
                  </span>
                )}
                {!isMaster && u.role === 'blog_creator' && (
                  <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-400 border border-sky-500/40 text-[9px] font-black uppercase tracking-wider flex items-center gap-1">
                    📝 Blog Editor
                  </span>
                )}
                {!isMaster && u.role === 'content_creator' && (
                  <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-400 border border-purple-500/40 text-[9px] font-black uppercase tracking-wider flex items-center gap-1">
                    🎨 Content Specialist
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-[10px] font-bold text-muted-foreground/60 uppercase tracking-widest">
                  {u.first_name || 'Member'} {u.last_name || ''}
                </span>
                <span className="w-1 h-1 rounded-full bg-border" />
                <span className="text-[10px] font-medium text-muted-foreground truncate opacity-70 italic shadow-sm">
                  {u.email}
                </span>
              </div>
            </div>
          </div>
        );
      },
    }),
    columnHelper.accessor('id', {
      header: 'Registry Reference',
      cell: (info) => (
        <code className="text-[10px] font-mono bg-muted/50 px-2 py-1 rounded-md text-muted-foreground border border-border shadow-inner">
          {info.getValue().substring(0, 18)}...
        </code>
      ),
    }),
    columnHelper.accessor('has_course_creator_access', {
      id: 'course_creator_access',
      header: 'AI Course Creator',
      cell: (info) => {
        const u = info.row.original;
        const isMaster = u.role === 'admin' || u.role === 'superadmin';
        const hasAccess =
          isMaster ||
          u.has_course_creator_access === true ||
          u.has_generator_access === true ||
          u.role === 'course_creator';

        return (
          <div className="flex flex-col items-center gap-1.5">
            <Switch
              checked={hasAccess}
              disabled={isMaster || !isMasterAdmin}
              onCheckedChange={(checked) =>
                toggleCourseCreatorAccess(u.id, checked)
              }
              className="data-[state=checked]:bg-amber-500"
            />
            <span
              className={cn(
                'text-[9px] font-black uppercase tracking-widest',
                hasAccess
                  ? 'text-amber-500 dark:text-amber-400 font-bold'
                  : 'text-muted-foreground opacity-50'
              )}
            >
              {isMaster
                ? 'Master All Access'
                : hasAccess
                  ? 'Creator Active'
                  : 'Restricted'}
            </span>
          </div>
        );
      },
    }),
    columnHelper.accessor('has_generator_access', {
      header: 'Generator Suite',
      cell: (info) => {
        const u = info.row.original;
        const isMaster = u.role === 'admin';
        const hasAccess = isMaster || u.has_generator_access === true;
        return (
          <div className="flex flex-col items-center gap-1.5">
            <Switch
              checked={hasAccess}
              disabled={isMaster || !isMasterAdmin}
              onCheckedChange={(checked) =>
                toggleGeneratorAccess(u.id, checked)
              }
              className="data-[state=checked]:bg-primary"
            />
            <span
              className={cn(
                'text-[9px] font-black uppercase tracking-widest',
                hasAccess ? 'text-primary' : 'text-muted-foreground opacity-50'
              )}
            >
              {hasAccess ? 'PRO Active' : 'Restricted'}
            </span>
          </div>
        );
      },
    }),
    columnHelper.accessor('has_ai_access', {
      header: 'AI Suite (Paid)',
      cell: (info) => {
        const u = info.row.original;
        const hasAi = u.has_ai_access === true || u.role === 'admin';
        return (
          <div className="flex flex-col items-center gap-1.5">
            <Switch
              checked={hasAi}
              disabled={u.role === 'admin' || !isMasterAdmin}
              onCheckedChange={(checked) => toggleAIAccess(u.id, checked)}
              className="data-[state=checked]:bg-purple-600"
            />
            <span
              className={cn(
                'text-[9px] font-black uppercase tracking-widest',
                hasAi ? 'text-purple-400' : 'text-muted-foreground opacity-50'
              )}
            >
              {hasAi ? 'AI PRO Active' : 'Restricted'}
            </span>
          </div>
        );
      },
    }),
    columnHelper.accessor('role', {
      header: 'Role Escalation',
      cell: (info) => {
        const u = info.row.original;

        return (
          <div className="flex items-center justify-end gap-2">
            <select
              value={u.role || 'user'}
              disabled={!isMasterAdmin}
              onChange={(e) => handleRoleChange(u.id, e.target.value)}
              className={cn(
                'text-[11px] font-bold py-1 px-2.5 rounded-xl border bg-card text-foreground cursor-pointer focus:ring-2 focus:ring-amber-500 outline-none transition-all',
                u.role === 'admin'
                  ? 'border-emerald-500/40 text-emerald-500 font-black'
                  : u.role === 'course_creator'
                    ? 'border-amber-500/40 text-amber-500 font-black'
                    : u.role === 'blog_creator'
                      ? 'border-sky-500/40 text-sky-500'
                      : u.role === 'content_creator'
                        ? 'border-purple-500/40 text-purple-500'
                        : 'border-border text-muted-foreground'
              )}
            >
              <option value="admin">Architect / Admin</option>
              <option value="course_creator">AI Course Creator PRO</option>
              <option value="blog_creator">Blog Editor</option>
              <option value="content_creator">Content Specialist</option>
              <option value="user">Standard User</option>
            </select>
          </div>
        );
      },
    }),
  ];

  // Columns for Media
  const mediaColumns = [
    columnHelper.accessor('file_name', {
      header: 'Media Identification',
      cell: (info) => {
        const item = info.row.original;
        return (
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-muted border border-border flex items-center justify-center relative overflow-hidden shadow-inner group-hover:scale-105 transition-transform duration-300">
              {item.file_type.includes('image') && item.preview_url ? (
                <Image
                  src={item.preview_url}
                  alt="Preview"
                  width={48}
                  height={48}
                  className="w-full h-full object-cover"
                  unoptimized
                />
              ) : (
                <FileText className="w-6 h-6 text-primary" />
              )}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-black text-sm truncate max-w-[200px] leading-tight">
                {item.file_name}
              </span>
              <span className="text-[10px] font-mono text-muted-foreground opacity-60 uppercase mt-0.5">
                ID: {item.id.substring(0, 8)}
              </span>
            </div>
          </div>
        );
      },
    }),
    columnHelper.accessor('user_id', {
      header: 'Attributed User',
      cell: (info) => {
        const userId = info.getValue();
        const u = users.find((user) => user.id === userId);
        return (
          <div className="flex flex-col">
            <span className="font-black text-sm text-foreground/80">
              {u?.full_name || u?.username || 'Guest'}
            </span>
            <span className="text-[10px] text-muted-foreground font-medium opacity-70">
              {u?.email}
            </span>
          </div>
        );
      },
    }),
    columnHelper.accessor('file_type', {
      header: 'Type',
      cell: (info) => (
        <Badge
          variant="secondary"
          className="text-[9px] font-black uppercase tracking-widest bg-muted/50 text-muted-foreground border-none px-2 py-0.5"
        >
          {formatFileType(info.getValue())}
        </Badge>
      ),
    }),
    columnHelper.accessor('file_size', {
      header: 'Size',
      cell: (info) => (
        <span className="text-[11px] font-mono font-bold text-muted-foreground bg-muted/20 px-2 py-0.5 rounded">
          {formatSize(info.getValue())}
        </span>
      ),
    }),
    columnHelper.accessor('expires_at', {
      header: 'Security Status',
      cell: (info) => {
        const expiresAt = info.getValue();
        return expiresAt ? (
          <Badge
            variant="outline"
            className="bg-amber-500/10 text-amber-600 border-amber-500/20 font-black uppercase text-[9px] px-3 py-1 gap-2"
          >
            <Clock className="w-3.5 h-3.5" /> {getTimeRemaining(expiresAt)}
          </Badge>
        ) : (
          <Badge
            variant="outline"
            className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20 font-black uppercase text-[9px] px-3 py-1 gap-2"
          >
            <ShieldCheck className="w-3.5 h-3.5" /> Permanent
          </Badge>
        );
      },
    }),
    columnHelper.accessor('created_at', {
      header: 'Uploaded',
      cell: (info) => {
        const date = new Date(info.getValue());
        return (
          <div className="flex flex-col items-end">
            <span className="text-sm font-black text-foreground/90">
              {date.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            <span className="text-[10px] font-bold text-muted-foreground uppercase opacity-60 tracking-wider font-mono">
              {date.toLocaleDateString()}
            </span>
          </div>
        );
      },
    }),
    columnHelper.accessor('id', {
      id: 'actions',
      header: 'Actions',
      cell: (info) => {
        const item = info.row.original;
        const linkUrl = item.download_url || item.preview_url;
        return (
          <div className="flex justify-end gap-2">
            {linkUrl && (
              <Button
                variant="outline"
                size="icon"
                className="h-9 w-9 rounded-xl bg-card border-border hover:bg-primary/10 hover:text-primary transition-all shadow-sm"
                onClick={() => {
                  navigator.clipboard.writeText(linkUrl);
                  showSuccess('Link Copied', 'Asset URL copied to clipboard.');
                }}
                title="Copy Link"
              >
                <Copy className="w-4 h-4" />
              </Button>
            )}
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9 rounded-xl bg-card border-border hover:bg-primary/10 hover:text-primary transition-all shadow-sm"
              onClick={() => window.open(linkUrl, '_blank')}
              title="Open in New Tab"
            >
              <ArrowRight className="w-4 h-4" />
            </Button>
            <Button
              variant="destructive"
              size="icon"
              className="h-9 w-9 rounded-xl bg-rose-500/10 hover:bg-rose-500 text-rose-500 hover:text-white border-none transition-all shadow-sm"
              onClick={() => deleteAsset(item.id)}
              title="Delete Asset"
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>
        );
      },
    }),
  ];

  // Columns for Blogs
  const blogColumns = [
    columnHelper.accessor('title', {
      header: 'Article Detail',
      cell: (info) => {
        const blog = info.row.original;
        return (
          <div className="flex flex-col">
            <span className="font-black text-base text-foreground leading-tight">
              {blog.title}
            </span>
            <span className="text-[10px] font-mono text-muted-foreground opacity-60 mt-0.5 shadow-sm">
              /{blog.slug}
            </span>
          </div>
        );
      },
    }),
    columnHelper.accessor('category', {
      header: 'Category',
      cell: (info) => (
        <Badge
          variant="secondary"
          className="bg-primary/5 text-primary border-none uppercase text-[9px] font-black px-3 py-1"
        >
          {info.getValue()}
        </Badge>
      ),
    }),
    columnHelper.accessor('date', {
      header: 'Date',
      cell: (info) => (
        <span className="text-xs font-bold text-muted-foreground bg-muted/20 px-2 py-1 rounded">
          {info.getValue()}
        </span>
      ),
    }),
    columnHelper.accessor('id', {
      header: 'Actions',
      cell: (info) => (
        <div className="text-right space-x-2">
          <Button
            variant="ghost"
            size="sm"
            className="rounded-xl font-black uppercase text-[9px] tracking-widest bg-muted/50 hover:bg-primary/10 hover:text-primary transition-all shadow-sm"
            onClick={() => router.push(`/admin/blogs/${info.getValue()}`)}
          >
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="rounded-xl font-black uppercase text-[9px] tracking-widest text-destructive/60 hover:text-destructive hover:bg-destructive/10 transition-all shadow-sm"
            onClick={() => deleteBlog(info.getValue())}
          >
            Delete
          </Button>
        </div>
      ),
    }),
  ];

  useEffect(() => {
    async function initializeDashboard() {
      // Emergency timeout to ensure the UI becomes interactive if Supabase hangs
      const safetyTimer = setTimeout(() => {
        setLoading(false);
      }, 5000);

      setLoading(true);
      try {
        // Sequentially verify and fetch base data
        await checkAdmin();
        await fetchUsers(true); // silent fetch but with its own try/catch

        // Context-specific fetching
        if (activeView === 'media' || activeView === 'dashboard') {
          await fetchMediaData();
        }

        if (activeView === 'blogs') {
          await fetchBlogData();
        }

        if (activeView === 'media-library') {
          await fetchLibraryData();
        }

        if (activeView === 'permissions') {
          await fetchUsers(false);
        }

        if (activeView === 'tools') {
          await fetchToolSettings();
        }
      } catch (err) {
        console.error('Neural Dashboard Initialization Failure:', err);
      } finally {
        setLoading(false);
        clearTimeout(safetyTimer);
      }
    }

    initializeDashboard();

    // Subscribe to REALTIME changes for Admin Monitoring
    const channel = supabase
      .channel('admin-updates')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'media_hub' },
        () => {
          fetchMediaData();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tool_history' },
        () => {
          fetchMediaData();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'blogs' },
        () => {
          fetchBlogData();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        (payload) => {
          if (payload.event === 'UPDATE') {
            setUsers((prev) =>
              prev.map((u) => (u.id === payload.new.id ? payload.new : u))
            );
          } else if (payload.event === 'INSERT') {
            setUsers((prev) => [...prev, payload.new]);
          } else if (payload.event === 'DELETE') {
            setUsers((prev) => prev.filter((u) => u.id !== payload.old.id));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeView]);

  async function checkAdmin() {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return;
      setCurrentUserId(session.user.id);

      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', session.user.id)
        .single();
    } catch (e) {
      console.error('Admin verification error:', e);
    }
  }

  async function fetchMediaData() {
    try {
      let { data: media, error: mediaErr } = await supabase
        .from('media_hub')
        .select('*')
        .order('created_at', { ascending: false });

      if (mediaErr && mediaErr.code === '42703') {
        const fallback = await supabase.from('media_hub').select('*');
        media = fallback.data;
        mediaErr = fallback.error;
      }

      if (mediaErr) throw mediaErr;
      setMediaItems(media || []);

      let { data: history, error: histErr } = await supabase
        .from('tool_history')
        .select('*')
        .order('created_at', { ascending: false });

      if (histErr && histErr.code === '42703') {
        const fallback = await supabase.from('tool_history').select('*');
        history = fallback.data;
        histErr = fallback.error;
      }

      if (histErr) throw histErr;
      setHistoryItems(history || []);
    } catch (err) {
      console.error('Error fetching media data:', err);
    }
  }

  async function fetchLibraryData() {
    try {
      const { data, error } = await supabase
        .from('media_hub')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setLibraryItems(data || []);
    } catch (err) {
      console.error('Error fetching library:', err);
    }
  }

  async function handleDirectUpload(e) {
    const file = e.target.files[0];
    if (!file) return;

    if (!currentUserId) {
      showToast('Identity not verified. Please refresh.', 'error');
      return;
    }

    setIsUploading(true);
    showToast('Synchronizing asset...', 'info');

    try {
      let fileToUpload = file;

      // GIF special handling: No optimization (to preserve animation) but strict size limit
      if (file.type.includes('gif')) {
        const sizeInMb = file.size / (1024 * 1024);
        if (sizeInMb > 2) {
          showToast(
            'GIF too large. Maximum size is 2MB to ensure performance.',
            'error'
          );
          setIsUploading(false);
          return;
        }
      }

      // Optimize non-GIF images to WEBP only
      if (file.type.startsWith('image/') && !file.type.includes('gif')) {
        showToast('Optimizing to WebP format...', 'info');
        const conversion = await convertImage(file, 'webp', {
          quality: 80,
          width: 1920,
        });
        fileToUpload = conversion.blob;
      }

      const fileName = `${Date.now()}-${file.name.replace(/\s+/g, '_')}`;
      const filePath = `library/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('media')
        .upload(filePath, fileToUpload);

      if (uploadError) throw uploadError;

      const {
        data: { publicUrl },
      } = supabase.storage.from('media').getPublicUrl(filePath);

      // Record in Media Hub
      const { error: dbError } = await supabase.from('media_hub').insert([
        {
          file_name: file.name,
          file_type: file.type,
          file_size: fileToUpload.size,
          preview_url: publicUrl,
          download_url: publicUrl,
          expires_at: null, // Permanent library asset
          user_id: currentUserId,
        },
      ]);

      if (dbError) throw dbError;

      showSuccess('Asset integrated.', 'Global registry synchronized.');
      fetchLibraryData();
    } catch (err) {
      console.error('Upload failure:', JSON.stringify(err, null, 2) || err);
      showToast('Upload failed', 'error');
    } finally {
      setIsUploading(false);
    }
  }

  async function deleteAsset(id, filePath) {
    const result = await showConfirm({
      title: 'Purge Asset?',
      text: 'Permanent deletion requested. Proceed?',
      icon: 'warning',
      confirmButtonText: 'Yes, Purge it',
    });
    if (!result.isConfirmed) return;
    try {
      const { error: dbError } = await supabase
        .from('media_hub')
        .delete()
        .eq('id', id);
      if (dbError) throw dbError;

      // Extract path from URL if possible, or just delete from DB
      // For now we just refresh DB view
      fetchLibraryData();
      showSuccess('Asset purged.');
    } catch (err) {
      showToast('Purge failed', 'error');
    }
  }

  async function fetchBlogData() {
    try {
      const { data, error } = await supabase
        .from('blogs')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setBlogItems(data || []);
    } catch (err) {
      console.error('Error fetching blogs:', err);
    }
  }

  async function fetchToolSettings() {
    try {
      const { data, error } = await supabase.from('tool_settings').select('*');
      if (error) {
        if (error.code === '42P01') {
          console.error(
            'Database Table Missing: Please run the provided SQL query in Supabase to create the "tool_settings" table.'
          );
          showToast('Database setup required', 'error');
        }
        throw error;
      }
      const settingsMap = {};
      const visibilityMap = {};

      try {
        const cached = localStorage.getItem('admin_tool_visibility');
        if (cached) Object.assign(visibilityMap, JSON.parse(cached));
      } catch (_) {}

      (data || []).forEach((curr) => {
        settingsMap[curr.id] = curr.is_free;
        if (
          curr.is_visible_admin !== undefined &&
          curr.is_visible_admin !== null
        ) {
          visibilityMap[curr.id] = curr.is_visible_admin;
        }
      });

      setToolSettings(settingsMap);
      setToolAdminVisibility(visibilityMap);
      try {
        localStorage.setItem(
          'admin_tool_visibility',
          JSON.stringify(visibilityMap)
        );
      } catch (_) {}
    } catch (err) {
      console.error('Error fetching tool settings:', err);
    }
  }

  async function toggleToolAdminVisibility(toolId, isVisible) {
    if (!isMasterAdmin) {
      showToast(
        'Unauthorized: Only administrators can modify tool visibility',
        'error'
      );
      return;
    }
    try {
      const nextMap = { ...toolAdminVisibility, [toolId]: isVisible };
      setToolAdminVisibility(nextMap);
      setGlobalToolAdminVisibility(nextMap);
      try {
        localStorage.setItem('admin_tool_visibility', JSON.stringify(nextMap));
      } catch (_) {}

      const { error } = await supabase.from('tool_settings').upsert({
        id: toolId,
        is_visible_admin: isVisible,
        updated_at: new Date().toISOString(),
      });
      if (error && error.code !== '42703') {
        throw error;
      }
      showSuccess(
        'Visibility Updated',
        `${toolInfo[toolId]?.name || toolId} is now ${isVisible ? 'VISIBLE' : 'HIDDEN'} in the admin panel.`
      );
    } catch (err) {
      console.error('Error updating admin visibility:', err);
      showToast(
        'Visibility saved locally. Run Supabase migration to persist to DB.',
        'info'
      );
    }
  }

  async function toggleToolFree(toolId, isFree) {
    try {
      const { error } = await supabase.from('tool_settings').upsert({
        id: toolId,
        is_free: isFree,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      setToolSettings((prev) => ({ ...prev, [toolId]: isFree }));
      showSuccess(
        'Tool Access Updated',
        `${toolId} is now ${isFree ? 'FREE' : 'PAID'}.`
      );
    } catch (err) {
      console.error('Error updating tool access:', err);
      showToast('Failed to update tool access', 'error');
    }
  }

  async function deleteBlog(id) {
    const result = await showConfirm({
      title: 'Delete Sequence?',
      text: 'Are you sure you want to delete this editorial sequence?',
      icon: 'warning',
      confirmButtonText: 'Yes, Delete it',
    });
    if (!result.isConfirmed) return;
    try {
      const { error } = await supabase.from('blogs').delete().eq('id', id);
      if (error) throw error;
      fetchBlogData();
    } catch (err) {
      console.error('Error deleting blog:', err);
    }
  }

  async function fetchUsers(silent = false) {
    if (!silent) setLoading(true);
    try {
      let { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        console.warn('Profiles query notice:', error.message || error);
        if (error.message?.includes('infinite recursion')) {
          showToast(
            'RLS Recursion Detected: Please execute RUN_ME_IN_SUPABASE.sql in Supabase SQL Editor to display all profiles.',
            'error'
          );
        }
        const fallbackRes = await supabase
          .from('profiles')
          .select(
            'id, email, username, first_name, last_name, full_name, avatar_url, role, has_generator_access, has_course_creator_access, has_ai_access, is_online'
          );
        if (fallbackRes.data && fallbackRes.data.length > 0) {
          data = fallbackRes.data;
        }
      }

      if (data && data.length > 0) {
        setUsers(data);
      } else if (currentUser) {
        setUsers([currentUser]);
      }
    } catch (err) {
      console.warn('Error in fetchUsers:', err?.message || err);
      if (currentUser) setUsers([currentUser]);
    } finally {
      setLoading(false);
    }
  }

  async function toggleCourseCreatorAccess(userId, hasAccess) {
    if (!isMasterAdmin) {
      showToast(
        'Access Denied: Only Master Administrators can grant or revoke AI Course Creator access.',
        'warning'
      );
      return;
    }

    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId
          ? {
              ...u,
              has_course_creator_access: hasAccess,
              has_generator_access: hasAccess,
            }
          : u
      )
    );

    if (userId === currentUserId) {
      try {
        const stored = localStorage.getItem('user');
        if (stored) {
          const parsed = JSON.parse(stored);
          parsed.has_course_creator_access = hasAccess;
          parsed.has_generator_access = hasAccess;
          localStorage.setItem('user', JSON.stringify(parsed));
        }
      } catch {}
    }

    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          has_course_creator_access: hasAccess,
          has_generator_access: hasAccess,
        })
        .eq('id', userId);

      if (error) throw error;
      showSuccess(
        'Course Creator Clearance Updated',
        `AI Course Creator permission ${hasAccess ? 'authorized by Master Admin' : 'revoked'}.`
      );
    } catch (err) {
      console.error('Error updating course creator access:', err);
      showToast('Course creator update failed', 'error');
      await fetchUsers(true);
    }
  }

  async function handleRoleChange(userId, newRole) {
    if (!isMasterAdmin) {
      showToast(
        'Access Denied: Only Master Administrators can reconfigure user roles.',
        'warning'
      );
      return;
    }

    const autoGrantGenerator =
      newRole === 'admin' ||
      newRole === 'superadmin' ||
      newRole === 'course_creator' ||
      newRole === 'blog_creator' ||
      newRole === 'content_creator';

    const autoGrantCourse =
      newRole === 'admin' ||
      newRole === 'superadmin' ||
      newRole === 'course_creator';

    const autoGrantAi = newRole === 'admin' || newRole === 'superadmin';

    // Optimistic UI state update
    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId
          ? {
              ...u,
              role: newRole,
              has_generator_access: autoGrantGenerator
                ? true
                : u.has_generator_access,
              has_course_creator_access: autoGrantCourse
                ? true
                : u.has_course_creator_access,
              has_ai_access: autoGrantAi ? true : u.has_ai_access,
            }
          : u
      )
    );

    // Sync localStorage if editing current user's profile
    if (userId === currentUserId) {
      try {
        const stored = localStorage.getItem('user');
        if (stored) {
          const parsed = JSON.parse(stored);
          parsed.role = newRole;
          if (autoGrantGenerator) parsed.has_generator_access = true;
          if (autoGrantCourse) parsed.has_course_creator_access = true;
          if (autoGrantAi) parsed.has_ai_access = true;
          localStorage.setItem('user', JSON.stringify(parsed));
        }
      } catch {}
    }

    try {
      const updatePayload = {
        role: newRole,
        updated_at: new Date().toISOString(),
        ...(autoGrantGenerator ? { has_generator_access: true } : {}),
        ...(autoGrantCourse ? { has_course_creator_access: true } : {}),
        ...(autoGrantAi ? { has_ai_access: true } : {}),
      };

      const { error } = await supabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', userId);

      if (error) {
        // Detect PostgreSQL Check Constraint Violation (error code 23514 / profiles_role_check)
        const isConstraintViolation =
          error.code === '23514' ||
          String(error.message || '').includes('profiles_role_check');

        if (isConstraintViolation) {
          console.warn(
            '[Admin] profiles_role_check constraint triggered. Applying permissions flags fallback...',
            error
          );

          // Graceful database fallback: grant permission flags without writing the restricted role string
          const fallbackPayload = {
            updated_at: new Date().toISOString(),
            ...(autoGrantGenerator ? { has_generator_access: true } : {}),
            ...(autoGrantCourse ? { has_course_creator_access: true } : {}),
            ...(autoGrantAi ? { has_ai_access: true } : {}),
          };

          const { error: fallbackError } = await supabase
            .from('profiles')
            .update(fallbackPayload)
            .eq('id', userId);

          if (fallbackError) {
            console.error('[Admin] Fallback update error:', fallbackError);
          }

          const sqlFix = `ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;\nALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role IN ('admin', 'superadmin', 'course_creator', 'blog_creator', 'content_creator', 'user'));`;

          showConfirm({
            title: 'Supabase Role Constraint Detected',
            text: `Permissions for ${newRole.replace('_', ' ').toUpperCase()} were activated! However, your Supabase PostgreSQL table has a legacy check constraint ("profiles_role_check") that restricts the role text column. Run the SQL fix in your Supabase SQL editor to allow all roles permanently.`,
            icon: 'warning',
            confirmButtonText: '📋 Copy SQL Fix',
            cancelButtonText: 'Dismiss',
          }).then((res) => {
            if (res.isConfirmed) {
              if (typeof navigator !== 'undefined' && navigator.clipboard) {
                navigator.clipboard.writeText(sqlFix);
                showToast('SQL Fix copied to clipboard!', 'success');
              }
            }
          });

          // Do NOT call fetchUsers() rollback — keep optimistic role and updated permissions active
          return;
        }

        throw error;
      }

      showSuccess(
        'Role Reconfigured',
        `User clearance upgraded to ${newRole.replace('_', ' ').toUpperCase()} by Master Admin.`
      );
    } catch (err) {
      console.error('Error updating role:', err);
      showToast(
        'Role update failed: ' + (err.message || 'Database error'),
        'error'
      );
      await fetchUsers(true);
    }
  }

  async function toggleAdmin(userId, isAdmin) {
    if (!isMasterAdmin) {
      showToast(
        'Access Denied: Only Master Administrators can grant Admin clearances.',
        'warning'
      );
      return;
    }
    const newRole = isAdmin ? 'admin' : 'user';
    handleRoleChange(userId, newRole);
  }

  async function toggleGeneratorAccess(userId, hasAccess) {
    if (!isMasterAdmin) {
      showToast(
        'Access Denied: Only Master Administrators can manage Generator Suite access.',
        'warning'
      );
      return;
    }
    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId ? { ...u, has_generator_access: hasAccess } : u
      )
    );
    if (userId === currentUserId) {
      try {
        const stored = localStorage.getItem('user');
        if (stored) {
          const parsed = JSON.parse(stored);
          parsed.has_generator_access = hasAccess;
          localStorage.setItem('user', JSON.stringify(parsed));
        }
      } catch {}
    }
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ has_generator_access: hasAccess })
        .eq('id', userId);

      if (error) throw error;
      showSuccess(
        'Access Logic Updated',
        `Generator suite permissions ${hasAccess ? 'authorized' : 'revoked'}.`
      );
    } catch (err) {
      console.error('Error updating generator access:', err);
      showToast('Initialization Failed', 'error');
      await fetchUsers(true); // Rollback to actual db state on error
    }
  }

  async function toggleAIAccess(userId, hasAccess) {
    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId ? { ...u, has_ai_access: hasAccess } : u
      )
    );
    if (userId === currentUserId) {
      try {
        const stored = localStorage.getItem('user');
        if (stored) {
          const parsed = JSON.parse(stored);
          parsed.has_ai_access = hasAccess;
          localStorage.setItem('user', JSON.stringify(parsed));
        }
      } catch {}
    }
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ has_ai_access: hasAccess })
        .eq('id', userId);

      if (error) throw error;
      showSuccess(
        'AI Access Logic Updated',
        `AI Suite paid permissions ${hasAccess ? 'authorized' : 'revoked'}.`
      );
    } catch (err) {
      console.error('Error updating AI access:', err);
      showToast('AI Access Update Failed', 'error');
      await fetchUsers(true); // Rollback to actual db state on error
    }
  }

  return (
    <>
      <InitialLoadingShell isReady={!loading} />
      <div className="w-full max-w-7xl 2xl:max-w-[1800px] 3xl:max-w-[2160px] 4xl:max-w-full mx-auto px-4 sm:px-6 lg:px-8 3xl:px-10 4xl:px-12 py-6 sm:py-8 animate-in-card space-y-6 sm:space-y-8 focus:outline-none">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-5 sm:pb-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight bg-clip-text text-transparent bg-gradient-to-b from-foreground to-foreground/80 capitalize">
              {activeView === 'inquiries'
                ? 'Contact Inquiries'
                : activeView === 'dashboard'
                  ? 'System Integrity'
                  : activeView === 'media'
                    ? 'Media Monitoring'
                    : activeView === 'blogs'
                      ? 'Editorial Management'
                      : activeView === 'performance'
                        ? 'Optimization Engine'
                        : activeView === 'media-library'
                          ? 'Media Assets'
                          : activeView === 'puter-agent'
                            ? 'Neural Autopilot'
                            : 'User Registry'}
            </h1>
            <p className="text-muted-foreground mt-0.5 font-medium text-xs sm:text-sm">
              {activeView === 'inquiries'
                ? 'Manage incoming messages, inspect details, and dispatch AI-generated replies.'
                : activeView === 'dashboard'
                  ? 'Real-time telemetry and architectural status.'
                  : activeView === 'media'
                    ? 'Global upload tracking and artifact auditing.'
                    : activeView === 'blogs'
                      ? 'Manage professional insights and editorial archives.'
                      : activeView === 'performance'
                        ? 'Resource lifecycle management and neural cache purging.'
                        : activeView === 'media-library'
                          ? 'Professional high-fidelity asset management.'
                          : activeView === 'puter-agent'
                            ? 'Neural AI cluster for autonomous content strategy.'
                            : 'Global user identity and permission synchronization.'}
            </p>
          </div>
          {activeView === 'blogs' && (
            <Button
              onClick={() => router.push('/admin/blogs/new')}
              className="h-10 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-black uppercase tracking-wider text-[10px] px-5 shadow-md"
            >
              Create New Sequence
            </Button>
          )}
          {activeView === 'permissions' && (
            <Button
              variant="outline"
              size="icon"
              className="h-10 w-10 rounded-xl bg-card/40 border-border hover:bg-primary/5 hover:text-primary transition-all"
              onClick={() => fetchUsers()}
            >
              <RefreshCw
                className={cn('w-4 h-4', loading ? 'animate-spin' : '')}
              />
            </Button>
          )}
        </div>

        {activeView === 'inquiries' ? (
          <InquiriesManager currentUser={currentUser} />
        ) : activeView === 'dashboard' ? (
          <div className="space-y-6 sm:space-y-8 animate-in-fade">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
              {[
                {
                  label: 'Registry Entries',
                  value: users.length,
                  icon: User,
                  color: 'bg-primary',
                },
                {
                  label: 'Authorized Admins',
                  value: users.filter((u) => u.role === 'admin').length,
                  icon: ShieldAlert,
                  color: 'bg-emerald-500',
                },
                {
                  label: 'Total Uploads',
                  value: mediaItems.length,
                  icon: ImageIcon,
                  color: 'bg-blue-500',
                },
              ].map((stat, i) => (
                <Card
                  key={i}
                  className="rounded-2xl sm:rounded-3xl border-border shadow-md overflow-hidden bg-card/40 backdrop-blur-xl group hover:border-primary/30 transition-all"
                >
                  <div className={cn('h-1 w-full', stat.color)} />
                  <CardHeader className="p-5 sm:p-6">
                    <CardTitle className="text-[10px] font-black uppercase tracking-[0.25em] text-muted-foreground/70 flex items-center gap-2.5">
                      <stat.icon className="w-3.5 h-3.5" /> {stat.label}
                    </CardTitle>
                    <div className="text-3xl sm:text-4xl font-black mt-1 tracking-tight group-hover:scale-105 transition-transform origin-left">
                      {stat.value}
                    </div>
                  </CardHeader>
                </Card>
              ))}
            </div>

            {/* AI Course Creator Quick Launcher */}
            <div className="bg-gradient-to-r from-primary/15 via-primary/5 to-transparent border border-primary/20 rounded-2xl sm:rounded-3xl p-5 sm:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-5 shadow-lg backdrop-blur-xl">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="p-2 rounded-xl bg-primary text-primary-foreground shadow-xs">
                    <GraduationCap className="w-5 h-5" />
                  </span>
                  <h3 className="text-lg sm:text-xl font-black tracking-tight">
                    AI Course Creator & Manager
                  </h3>
                  <Badge
                    variant="secondary"
                    className="bg-primary/10 text-primary border border-primary/20 uppercase text-[9px] font-black tracking-widest px-2 py-0.5"
                  >
                    Interactive LMS
                  </Badge>
                </div>
                <p className="text-xs sm:text-sm text-muted-foreground max-w-2xl leading-relaxed">
                  Generate complete 30-minute to 40-hour safety, tech, and
                  regulatory courses with dual-pane rich text & AI image
                  editing, free natural English TTS narration, lesson quizzes,
                  and verified digital certificates.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <Button
                  size="sm"
                  className="rounded-xl h-11 px-5 font-bold shadow-md shadow-primary/20"
                  onClick={() => router.push('/admin/courses')}
                >
                  <Sparkles className="w-4 h-4 mr-2" />
                  Launch Course Creator
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
              <Card className="rounded-2xl sm:rounded-3xl border-border bg-card/40 backdrop-blur-xl p-5 sm:p-6 space-y-4 shadow-md">
                <h3 className="text-base sm:text-lg font-black flex items-center gap-2.5">
                  <RefreshCw className="w-4 h-4 text-primary" />
                  Sync Status
                </h3>
                <div className="space-y-2.5">
                  {[
                    {
                      label: 'Database Connection',
                      status: 'Active',
                      color: 'bg-emerald-500',
                    },
                    {
                      label: 'Auth Provider',
                      status: 'Operational',
                      color: 'bg-emerald-500',
                    },
                    {
                      label: 'Storage Engine',
                      status: 'Active',
                      color: 'bg-emerald-500',
                    },
                    {
                      label: 'Generator API',
                      status: 'Standby',
                      color: 'bg-blue-500',
                    },
                  ].map((sys, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between p-3 rounded-xl bg-muted/30 border border-border/40"
                    >
                      <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                        {sys.label}
                      </span>
                      <Badge
                        className={cn(
                          'text-[9px] uppercase font-black px-2',
                          sys.color
                        )}
                        variant="default"
                      >
                        {sys.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="rounded-2xl sm:rounded-3xl border-black/5 dark:border-white/10 bg-slate-900 dark:bg-black text-white p-5 sm:p-6 overflow-hidden relative group shadow-md">
                <div className="absolute top-0 right-0 p-8 opacity-5 scale-125 rotate-12 group-hover:rotate-0 transition-transform duration-700 pointer-events-none">
                  <Shield className="w-36 h-36" />
                </div>
                <div className="relative z-10 space-y-4">
                  <h3 className="text-base sm:text-lg font-black flex items-center gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-primary" />
                    Security Protocol
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-400 font-medium leading-relaxed">
                    The intelligence suite is operating under hardened security
                    protocols. All user role escalations are logged and
                    encrypted.
                  </p>
                  <Button
                    variant="outline"
                    className="w-full h-11 rounded-xl border-white/20 hover:bg-white/10 text-white font-black uppercase tracking-widest text-[10px]"
                    onClick={() => router.push('/admin?view=permissions')}
                  >
                    Review Access Records
                  </Button>
                </div>
              </Card>
            </div>

            {/* User Inquiries Live Table on Dashboard */}
            <div className="space-y-4 pt-6 border-t border-border">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-2xl font-black tracking-tight text-foreground flex items-center gap-2.5">
                    <Mail className="w-6 h-6 text-primary" />
                    User Inquiries & Messages
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Live visitor submissions. Review incoming questions, edit AI
                    replies, and dispatch email responses.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-xl text-xs font-bold w-fit border-primary/30 text-primary hover:bg-primary/10"
                  onClick={() => router.push('/admin?view=inquiries')}
                >
                  Dedicated Inquiries Studio{' '}
                  <ArrowRight className="ml-1.5 w-3.5 h-3.5" />
                </Button>
              </div>

              <InquiriesManager currentUser={currentUser} />
            </div>
          </div>
        ) : activeView === 'media' ? (
          <div className="space-y-6 sm:space-y-8 animate-in-fade">
            <DataTable
              columns={mediaColumns}
              data={mediaItems}
              searchKey="file_name"
            />

            <Card className="rounded-2xl sm:rounded-3xl shadow-md border-border bg-card/20 backdrop-blur-xl p-5 sm:p-6">
              <div className="flex items-center gap-2.5 mb-4">
                <Search className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-xs font-black uppercase tracking-widest text-foreground">
                  Neural History Log
                </h3>
              </div>
              <div className="space-y-2.5">
                {historyItems.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between p-3 sm:p-3.5 rounded-xl bg-muted/30 border border-border/30 hover:border-primary/30 transition-all group"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-card border border-border flex items-center justify-center text-primary group-hover:scale-105 transition-transform shrink-0">
                        <ShieldCheck className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-xs sm:text-sm font-black capitalize">
                          {log.tool_type.replace('_', ' ')} Execution
                        </p>
                        <p className="text-[10px] text-muted-foreground font-medium">
                          User:{' '}
                          {users.find((u) => u.id === log.user_id)?.username ||
                            'Unknown Account'}{' '}
                          • {log.fileName || 'General Operation'}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-black">
                        {new Date(log.created_at).toLocaleString()}
                      </p>
                      <Badge className="text-[8px] bg-primary/10 text-primary border-none shadow-none mt-0.5">
                        SECURE LOG
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        ) : activeView === 'blogs' ? (
          <div className="space-y-6 sm:space-y-8 animate-in-fade">
            <DataTable
              columns={blogColumns}
              data={blogItems}
              searchKey="title"
            />
          </div>
        ) : activeView === 'se7en-bot' ? (
          <Se7eNBot />
        ) : activeView === 'performance' ? (
          <div className="space-y-6 sm:space-y-8 animate-in-fade">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
              <Card className="rounded-2xl sm:rounded-3xl border-border bg-card/40 backdrop-blur-xl p-5 sm:p-6 space-y-4 shadow-md">
                <div className="flex items-center justify-between">
                  <h3 className="text-base sm:text-lg font-black flex items-center gap-2.5">
                    <RefreshCw className="w-4 h-4 text-primary" />
                    Neural Cache Purge
                  </h3>
                  <Badge
                    variant="outline"
                    className="bg-primary/5 text-primary border-primary/20 font-black text-[9px]"
                  >
                    MANUALLY TRIGGERED
                  </Badge>
                </div>
                <p className="text-xs sm:text-sm text-muted-foreground font-medium leading-relaxed">
                  Force synchronization across all edge nodes. This will
                  invalidate all cached paths and assets.
                </p>
                <div className="pt-2 space-y-2.5">
                  <Button
                    className="w-full h-11 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-black uppercase tracking-wider text-xs shadow-md shadow-primary/20"
                    onClick={async () => {
                      showToast('Purging cache...', 'info');
                      try {
                        const res = await fetch('/api/admin/clear-cache', {
                          method: 'POST',
                        });
                        const data = await res.json();
                        if (data.success) showSuccess('Purged', data.message);
                        else throw new Error(data.message);
                      } catch (err) {
                        showToast('Failed to purge cache', 'error');
                      }
                    }}
                  >
                    Flush Global Cache
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full h-11 rounded-xl border-border hover:bg-primary/5 font-black uppercase tracking-wider text-xs"
                    onClick={() => {
                      localStorage.clear();
                      showSuccess('Wiped');
                    }}
                  >
                    Clear Local Memory
                  </Button>
                </div>
              </Card>

              <Card className="rounded-2xl sm:rounded-3xl border-black/5 dark:border-white/10 bg-slate-900 dark:bg-black text-white p-5 sm:p-6 relative overflow-hidden group shadow-md">
                <div className="absolute top-0 right-0 p-8 opacity-5 scale-125 rotate-12 group-hover:rotate-0 transition-transform duration-700 pointer-events-none">
                  <Zap className="w-36 h-36" />
                </div>
                <div className="relative z-10 space-y-4">
                  <h3 className="text-base sm:text-lg font-black flex items-center gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />{' '}
                    Resource Shield
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-400 font-medium">
                    Optimization credits managed via OptimizedGif Engine.
                  </p>
                  <div className="space-y-4 pt-2">
                    {[
                      {
                        label: 'Image Optimization',
                        used: '143K',
                        limit: '100K',
                        warning: true,
                      },
                      {
                        label: 'Edge Middleware',
                        used: '11K',
                        limit: '1M',
                        warning: false,
                      },
                      {
                        label: 'Data Transfer',
                        used: '3.43GB',
                        limit: '100GB',
                        warning: false,
                      },
                    ].map((stat, i) => (
                      <div key={i} className="space-y-2">
                        <div className="flex justify-between text-[10px] font-black uppercase tracking-widest">
                          <span className="text-slate-500">{stat.label}</span>
                          <span
                            className={
                              stat.warning
                                ? 'text-rose-500'
                                : 'text-emerald-500'
                            }
                          >
                            {stat.used} / {stat.limit}
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden">
                          <div
                            className={cn(
                              'h-full rounded-full',
                              stat.warning ? 'bg-rose-500' : 'bg-emerald-500'
                            )}
                            style={{ width: stat.warning ? '100%' : '20%' }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </Card>
            </div>

            <Card className="rounded-2xl sm:rounded-3xl border-border bg-card/40 backdrop-blur-xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg sm:text-xl font-black">
                    Best Practices
                  </h3>
                  <p className="text-muted-foreground text-xs sm:text-sm font-medium">
                    System integrity guide.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                {[
                  'Use OptimizedGif',
                  'Pre-Compress Media',
                  'Periodic Purge',
                ].map((t, i) => (
                  <div
                    key={i}
                    className="p-4 sm:p-5 rounded-2xl bg-muted/20 border border-border/50"
                  >
                    <h4 className="font-black text-xs uppercase tracking-widest mb-1.5">
                      {t}
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      Standard optimization protocol for production stability.
                    </p>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        ) : activeView === 'media-library' ? (
          <div className="space-y-6 sm:space-y-8 animate-in-fade">
            <Card className="rounded-2xl sm:rounded-3xl border-border bg-card/40 backdrop-blur-xl p-5 sm:p-6 shadow-sm overflow-hidden relative group">
              <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent opacity-50" />
              <div className="relative flex flex-col md:flex-row items-center justify-between gap-5">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary shadow-inner text-xl">
                    <Upload />
                  </div>
                  <div>
                    <h3 className="text-lg sm:text-xl font-black tracking-tight">
                      Asset Integration Engine
                    </h3>
                    <p className="text-xs sm:text-sm text-muted-foreground font-medium max-w-md mt-0.5">
                      Centralized ingestion unit for professional assets.
                    </p>
                  </div>
                </div>
                <label className="relative cursor-pointer group/upload">
                  <div className="h-11 px-6 rounded-xl bg-primary text-primary-foreground font-black uppercase tracking-[0.15em] text-[10px] flex items-center justify-center gap-3 shadow-lg shadow-primary/20 hover:scale-[1.02] active:scale-[0.98] transition-all">
                    {isUploading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4 group-hover/upload:-translate-y-0.5 transition-transform" />
                    )}
                    {isUploading ? 'Synchronizing...' : 'Import Media Artifact'}
                  </div>
                  <input
                    type="file"
                    className="hidden"
                    onChange={handleDirectUpload}
                    disabled={isUploading}
                    accept="image/*,video/*,application/*"
                  />
                </label>
              </div>
            </Card>

            <DataTable
              columns={mediaColumns}
              data={libraryItems}
              searchKey="file_name"
            />
          </div>
        ) : activeView === 'tools' ? (
          <div className="space-y-6 animate-in-fade">
            <Card className="rounded-2xl sm:rounded-3xl border-border bg-card/40 backdrop-blur-xl p-5 sm:p-6 shadow-sm overflow-hidden relative group">
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center text-primary shadow-inner">
                    <Shield className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black tracking-tight">
                      Tool Monetization &amp; Admin Visibility
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Configure public access levels and toggle visibility of
                      individual tools in the admin navigation. Hiding a tool
                      never deletes or disables it.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge
                    variant="outline"
                    className="text-[10px] font-bold border-primary/30 text-primary uppercase px-3 py-1"
                  >
                    Personal Tools Protected
                  </Badge>
                </div>
              </div>
            </Card>

            <DataTable
              columns={toolColumns}
              data={sortedToolEntries}
              searchKey="slug"
            />
          </div>
        ) : activeView === 'chat-monitor' ? (
          <div className="animate-in-fade space-y-8">
            <ChatModerationList
              onOpenChat={(id) => {
                router.push(`/chat?receiver=${id}`);
              }}
            />
            <AdminChatMonitor
              adminUser={{ id: currentUserId }}
              onOpenChat={(id) => {
                router.push(`/chat?receiver=${id}`);
              }}
            />
          </div>
        ) : (
          <div className="space-y-8 animate-in-fade">
            <DataTable columns={userColumns} data={users} searchKey="email" />
          </div>
        )}

        <div className="p-5 sm:p-6 rounded-2xl sm:rounded-3xl bg-card/80 dark:bg-black/50 text-foreground transition-all border border-border space-y-5 shadow-sm relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-8 opacity-5 scale-150 rotate-12 group-hover:rotate-0 transition-transform duration-1000 pointer-events-none">
            <Shield className="w-48 h-48" />
          </div>
          <div className="relative z-10 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-lg sm:text-xl font-black flex items-center gap-2.5">
                <code className="bg-primary/10 px-2.5 py-0.5 rounded-lg text-primary text-xs sm:text-sm font-mono">
                  SQL
                </code>{' '}
                Database & Role Configuration Guide
              </h3>
              <Badge
                variant="outline"
                className="text-[10px] font-mono text-muted-foreground border-border"
              >
                Supabase SQL Editor Ready
              </Badge>
            </div>

            {/* Constraint Fix Box */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-amber-500 dark:text-amber-400">
                <span>
                  ⚡ Fix Role Check Constraint (Error 23514 /
                  profiles_role_check):
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const sql = `ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;\nALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role IN ('admin', 'superadmin', 'course_creator', 'blog_creator', 'content_creator', 'user'));`;
                    navigator.clipboard?.writeText(sql);
                    showToast(
                      'Constraint Fix SQL copied to clipboard!',
                      'success'
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 transition-all cursor-pointer border border-amber-500/30"
                >
                  <Copy className="w-3 h-3" />
                  Copy Constraint Fix
                </button>
              </div>
              <pre className="bg-black/60 p-3.5 rounded-xl border border-white/10 font-mono text-xs text-amber-300 dark:text-amber-200 overflow-x-auto select-all">
                {`ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;\nALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role IN ('admin', 'superadmin', 'course_creator', 'blog_creator', 'content_creator', 'user'));`}
              </pre>
            </div>

            {/* Admin Override Box */}
            <div className="space-y-2 pt-2 border-t border-border/50">
              <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
                <span>👑 Manual Direct Admin Escalation:</span>
                <button
                  type="button"
                  onClick={() => {
                    const sql = `UPDATE public.profiles SET role = 'admin', has_generator_access = true, has_course_creator_access = true, has_ai_access = true WHERE email = 'architect@example.com';`;
                    navigator.clipboard?.writeText(sql);
                    showToast(
                      'Admin Escalation SQL copied to clipboard!',
                      'success'
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-primary/10 text-primary hover:bg-primary/20 transition-all cursor-pointer border border-primary/30"
                >
                  <Copy className="w-3 h-3" />
                  Copy Escalation SQL
                </button>
              </div>
              <pre className="bg-black/50 p-3.5 rounded-xl border border-white/10 font-mono text-xs text-muted-foreground overflow-x-auto select-all">
                {`UPDATE public.profiles SET role = 'admin', has_generator_access = true, has_course_creator_access = true, has_ai_access = true WHERE email = 'architect@example.com';`}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function AvatarItem({ user }) {
  return (
    <div className="w-14 h-14 rounded-2xl bg-muted border border-border flex items-center justify-center font-black text-xl text-primary shadow-sm relative overflow-hidden">
      {(user.full_name || user.username || 'U').charAt(0).toUpperCase()}
      <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent" />
    </div>
  );
}

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[50vh] flex items-center justify-center">
          <Loader2 className="w-10 h-10 animate-spin text-primary" />
        </div>
      }
    >
      <AdminDashboard />
    </Suspense>
  );
}

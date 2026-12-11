/**
 * scorm-parser.js
 *
 * SCORM 1.2 (.zip) Package Parser and Converter for LMS Course JSON.
 *
 * Supports:
 * 1. Multi-SCO / Multi-level imsmanifest.xml SCORM 1.2 packages (HTML lessons/topics)
 * 2. Single-SCO JS/React/Vite/Webpack/Rise SCORM 1.2 packages (extracts course data
 *    from .json, .js bundles, base64 payloads, JSON.parse calls, or <script> tags)
 *
 * Builds a 100% LMS-schema-compliant Course JSON payload via buildCourseJson & validateCourseJson.
 */

import JSZip from 'jszip';
import {
  normalizeHtmlContent,
  wrapInLmsContainer,
  calculateTopicDuration,
} from './html-normalizer.js';
import {
  isQuizHeading,
  isFinalExamHeading,
  parseQuizFromHtml,
  normalizeQuizQuestion,
  normalizeFinalExam,
} from './quiz-extractor.js';
import { buildCourseJson } from './schema-builder.js';
import { validateCourseJson } from './validator.js';

/**
 * Decodes common XML/HTML entities.
 * @param {string} str
 * @returns {string}
 */
function decodeXmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );
}

/**
 * Decodes a base64 string in both Browser and Node.js.
 * @param {string} b64
 * @returns {string}
 */
function decodeBase64Utf8(b64) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(b64, 'base64').toString('utf8');
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/**
 * Parses an XML attribute string into a key-value map.
 * @param {string} attrStr
 * @returns {Record<string, string>}
 */
function parseXmlAttributes(attrStr) {
  const attrs = {};
  if (!attrStr) return attrs;
  const regex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = regex.exec(attrStr)) !== null) {
    const key = match[1];
    const val = decodeXmlEntities(match[2] ?? match[3] ?? '');
    attrs[key] = val;
    const localKey = key.includes(':') ? key.split(':').pop() : key;
    if (!(localKey in attrs)) {
      attrs[localKey] = val;
    }
  }
  return attrs;
}

/**
 * Lightweight, pure-JS XML tree parser (works identically in Browser & Node.js).
 * @param {string} xmlString
 * @returns {object} Root node
 */
export function parseXmlTree(xmlString) {
  const cleaned = (xmlString || '')
    .replace(/^\uFEFF/, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const root = {
    tag: '#root',
    localName: '#root',
    attrs: {},
    children: [],
    text: '',
  };
  const stack = [root];

  const tokenRegex =
    /<!\[CDATA\[([\s\S]*?)\]\]>|<\/([a-zA-Z0-9_:-]+)\s*>|<([a-zA-Z0-9_:-]+)((?:\s+[a-zA-Z0-9_:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;

  let match;
  while ((match = tokenRegex.exec(cleaned)) !== null) {
    const current = stack[stack.length - 1];
    if (match[1] !== undefined) {
      current.text += match[1];
    } else if (match[2] !== undefined) {
      const closeName = match[2];
      for (let i = stack.length - 1; i > 0; i--) {
        if (
          stack[i].tag === closeName ||
          stack[i].localName === closeName.split(':').pop()
        ) {
          stack.length = i;
          break;
        }
      }
    } else if (match[3] !== undefined) {
      const tag = match[3];
      const localName = tag.includes(':') ? tag.split(':').pop() : tag;
      const attrs = parseXmlAttributes(match[4]);
      const isSelfClosing = match[5] === '/';
      const node = {
        tag,
        localName,
        attrs,
        children: [],
        text: '',
      };
      current.children.push(node);
      if (!isSelfClosing) {
        stack.push(node);
      }
    } else if (match[6] !== undefined) {
      current.text += decodeXmlEntities(match[6]);
    }
  }

  return root;
}

function findChild(node, localName) {
  if (!node || !Array.isArray(node.children)) return null;
  const target = localName.toLowerCase();
  return (
    node.children.find((c) => c.localName.toLowerCase() === target) || null
  );
}

function findChildren(node, localName) {
  if (!node || !Array.isArray(node.children)) return [];
  const target = localName.toLowerCase();
  return node.children.filter((c) => c.localName.toLowerCase() === target);
}

function findDescendant(node, localName) {
  if (!node || !Array.isArray(node.children)) return null;
  const target = localName.toLowerCase();
  for (const child of node.children) {
    if (child.localName.toLowerCase() === target) return child;
    const found = findDescendant(child, localName);
    if (found) return found;
  }
  return null;
}

function getNodeText(node) {
  if (!node) return '';
  let text = node.text || '';
  for (const child of node.children || []) {
    text += getNodeText(child);
  }
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Finds imsmanifest.xml in the ZIP archive, preferring the shallowest path.
 * @param {JSZip} zip
 * @returns {{ entry: object, basePrefix: string } | null}
 */
export function findManifestEntry(zip) {
  const candidates = [];
  zip.forEach((relativePath, file) => {
    if (!file.dir && /(?:^|\/)imsmanifest\.xml$/i.test(relativePath)) {
      const depth = relativePath.split('/').length;
      candidates.push({ relativePath, file, depth });
    }
  });

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.depth - b.depth);
  const best = candidates[0];
  const lastSlash = best.relativePath.lastIndexOf('/');
  const basePrefix =
    lastSlash >= 0 ? best.relativePath.slice(0, lastSlash + 1) : '';
  return { entry: best.file, basePrefix };
}

/**
 * Resolves a relative href inside the ZIP given a basePrefix and optional xml:base.
 * @param {string} basePrefix
 * @param {string} xmlBase
 * @param {string} href
 * @returns {string}
 */
function resolveZipPath(basePrefix, xmlBase, href) {
  if (!href) return '';
  const cleanHref = href.split('#')[0].split('?')[0].trim();
  if (!cleanHref) return '';

  const parts = [];
  const combined = [basePrefix, xmlBase, cleanHref]
    .filter(Boolean)
    .join('/')
    .replace(/\\/g, '/');

  for (const seg of combined.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

/**
 * Looks up a file in JSZip case-insensitively.
 * @param {JSZip} zip
 * @param {string} path
 * @returns {object|null}
 */
function getZipFileCaseInsensitive(zip, path) {
  if (!path) return null;
  const direct = zip.file(path);
  if (direct) return direct;
  const lower = path.toLowerCase();
  let matched = null;
  zip.forEach((relPath, file) => {
    if (!matched && !file.dir && relPath.toLowerCase() === lower) {
      matched = file;
    }
  });
  return matched;
}

/**
 * Parses SCORM 1.2 imsmanifest.xml into courseTitle, organizations, and resources.
 * @param {string} xmlText
 * @returns {object}
 */
export function parseImsManifest(xmlText) {
  const tree = parseXmlTree(xmlText);
  const manifest = findChild(tree, 'manifest') || tree;

  const resourcesNode = findChild(manifest, 'resources');
  const resourcesBase = resourcesNode?.attrs?.base || '';
  const resourcesMap = new Map();

  for (const resNode of findChildren(resourcesNode, 'resource')) {
    const id = resNode.attrs.identifier || '';
    if (!id) continue;
    const resBase = resNode.attrs.base || resourcesBase || '';
    const href = resNode.attrs.href || '';
    const scormtype = (
      resNode.attrs.scormtype ||
      resNode.attrs['adlcp:scormtype'] ||
      ''
    ).toLowerCase();
    const files = findChildren(resNode, 'file')
      .map((f) => f.attrs.href)
      .filter(Boolean);

    resourcesMap.set(id, {
      identifier: id,
      href: href || files[0] || '',
      base: resBase,
      scormtype,
      type: resNode.attrs.type || 'webcontent',
      files,
    });
  }

  function parseItemNode(itemNode) {
    const titleNode = findChild(itemNode, 'title');
    const title = getNodeText(titleNode);
    const identifier = itemNode.attrs.identifier || '';
    const identifierref = itemNode.attrs.identifierref || '';
    const isvisible = itemNode.attrs.isvisible !== 'false';
    const childItems = findChildren(itemNode, 'item')
      .map(parseItemNode)
      .filter((c) => c.isvisible || c.children.length > 0);

    const resource = identifierref
      ? resourcesMap.get(identifierref) || null
      : null;

    return {
      identifier,
      identifierref,
      title,
      isvisible,
      resource,
      children: childItems,
    };
  }

  const orgsNode = findChild(manifest, 'organizations');
  const defaultOrgId = orgsNode?.attrs?.default || '';
  const orgNodes = findChildren(orgsNode, 'organization');
  const selectedOrg =
    (defaultOrgId &&
      orgNodes.find((o) => o.attrs.identifier === defaultOrgId)) ||
    orgNodes[0] ||
    null;

  let courseTitle = '';
  if (selectedOrg) {
    const orgTitleNode = findChild(selectedOrg, 'title');
    courseTitle = getNodeText(orgTitleNode);
  }

  if (!courseTitle) {
    const metadataNode = findChild(manifest, 'metadata');
    const generalNode = metadataNode
      ? findDescendant(metadataNode, 'general')
      : null;
    const metaTitleNode = generalNode ? findChild(generalNode, 'title') : null;
    if (metaTitleNode) {
      const langStr = findChild(metaTitleNode, 'langstring') || metaTitleNode;
      courseTitle = getNodeText(langStr);
    }
  }

  const items = selectedOrg
    ? findChildren(selectedOrg, 'item')
        .map(parseItemNode)
        .filter((item) => item.isvisible || item.children.length > 0)
    : [];

  return {
    courseTitle,
    items,
    resourcesMap,
  };
}

/**
 * Extracts <title>, <body>, and any frame/meta redirect targets from HTML.
 * @param {string} html
 * @returns {{ title: string, bodyHtml: string, redirectHref: string }}
 */
function extractHtmlParts(html) {
  const raw = html || '';
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeXmlEntities(titleMatch[1].replace(/<[^>]+>/g, '').trim())
    : '';

  const frameMatch = raw.match(/<frame[^>]+src\s*=\s*["']([^"']+)["']/i);
  const metaMatch = raw.match(
    /<meta[^>]+http-equiv\s*=\s*["']refresh["'][^>]+content\s*=\s*["'][^"']*url=([^"';\s]+)/i
  );

  const bodyMatch = raw.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  let bodyHtml = bodyMatch ? bodyMatch[1] : raw;

  bodyHtml = bodyHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '');

  const plainText = bodyHtml.replace(/<[^>]+>/g, '').trim();
  const redirectHref =
    !plainText && (frameMatch?.[1] || metaMatch?.[1])
      ? frameMatch?.[1] || metaMatch?.[1]
      : '';

  return { title, bodyHtml, redirectHref };
}

/**
 * Safe pure-JS recursive-descent parser for JS object/array data literals
 * (supports unquoted keys, single/double/template strings, trailing commas, !0/!1, void 0).
 * Never executes arbitrary code.
 *
 * @param {string} src
 * @param {number} [startPos=0]
 * @returns {{ value: any, endPos: number } | null}
 */
export function parseJsDataLiteral(src, startPos = 0) {
  let i = startPos;
  const len = src.length;

  function skipWsAndComments() {
    while (i < len) {
      const ch = src[i];
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        i++;
      } else if (ch === '/' && src[i + 1] === '/') {
        i += 2;
        while (i < len && src[i] !== '\n') i++;
      } else if (ch === '/' && src[i + 1] === '*') {
        i += 2;
        while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
        i += 2;
      } else {
        break;
      }
    }
  }

  function parseString(quote) {
    i++; // skip opening quote
    let out = '';
    while (i < len) {
      const ch = src[i];
      if (ch === quote) {
        i++;
        return out;
      }
      if (ch === '\\') {
        i++;
        const esc = src[i];
        i++;
        if (esc === 'n') out += '\n';
        else if (esc === 'r') out += '\r';
        else if (esc === 't') out += '\t';
        else if (esc === 'b') out += '\b';
        else if (esc === 'f') out += '\f';
        else if (esc === 'u') {
          if (src[i] === '{') {
            const endBrace = src.indexOf('}', i + 1);
            if (endBrace !== -1) {
              out += String.fromCodePoint(
                parseInt(src.slice(i + 1, endBrace), 16)
              );
              i = endBrace + 1;
            }
          } else {
            const hex = src.slice(i, i + 4);
            out += String.fromCharCode(parseInt(hex, 16));
            i += 4;
          }
        } else if (esc === 'x') {
          const hex = src.slice(i, i + 2);
          out += String.fromCharCode(parseInt(hex, 16));
          i += 2;
        } else {
          out += esc ?? '';
        }
      } else {
        if (quote === '`' && ch === '$' && src[i + 1] === '{') {
          return null; // Dynamic template expression -> abort literal parse
        }
        out += ch;
        i++;
      }
    }
    return null;
  }

  function parseValue(depth) {
    if (depth > 40) return undefined;
    skipWsAndComments();
    if (i >= len) return undefined;

    const ch = src[i];

    if (ch === '{') return parseObject(depth + 1);
    if (ch === '[') return parseArray(depth + 1);
    if (ch === '"' || ch === "'" || ch === '`') {
      const s = parseString(ch);
      return s === null ? undefined : s;
    }

    // Minified booleans: !0 or !1
    if (ch === '!' && (src[i + 1] === '0' || src[i + 1] === '1')) {
      const val = src[i + 1] === '0';
      i += 2;
      return val;
    }

    // Numbers
    if (
      (ch >= '0' && ch <= '9') ||
      (ch === '-' && src[i + 1] >= '0' && src[i + 1] <= '9') ||
      (ch === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')
    ) {
      const numMatch = src
        .slice(i, i + 40)
        .match(/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
      if (numMatch) {
        i += numMatch[0].length;
        return Number(numMatch[0]);
      }
    }

    // Keywords: true, false, null, undefined, void 0
    if (src.startsWith('true', i) && !/[a-zA-Z0-9_$]/.test(src[i + 4] || '')) {
      i += 4;
      return true;
    }
    if (src.startsWith('false', i) && !/[a-zA-Z0-9_$]/.test(src[i + 5] || '')) {
      i += 5;
      return false;
    }
    if (src.startsWith('null', i) && !/[a-zA-Z0-9_$]/.test(src[i + 4] || '')) {
      i += 4;
      return null;
    }
    if (
      src.startsWith('undefined', i) &&
      !/[a-zA-Z0-9_$]/.test(src[i + 9] || '')
    ) {
      i += 9;
      return null;
    }
    if (src.startsWith('void 0', i)) {
      i += 6;
      return null;
    }

    return undefined;
  }

  function parseArray(depth) {
    i++; // skip '['
    const arr = [];
    while (i < len) {
      skipWsAndComments();
      if (src[i] === ']') {
        i++;
        return arr;
      }
      const val = parseValue(depth);
      if (val === undefined) return undefined;
      arr.push(val);
      skipWsAndComments();
      if (src[i] === ',') {
        i++;
      } else if (src[i] === ']') {
        i++;
        return arr;
      } else {
        return undefined;
      }
    }
    return undefined;
  }

  function parseObject(depth) {
    i++; // skip '{'
    const obj = {};
    while (i < len) {
      skipWsAndComments();
      if (src[i] === '}') {
        i++;
        return obj;
      }

      let key;
      if (src[i] === '"' || src[i] === "'") {
        key = parseString(src[i]);
      } else {
        const idMatch = src
          .slice(i, i + 100)
          .match(/^[a-zA-Z_$][a-zA-Z0-9_$]*/);
        if (!idMatch) return undefined;
        key = idMatch[0];
        i += key.length;
      }
      if (key === null || key === undefined) return undefined;

      skipWsAndComments();
      if (src[i] !== ':') return undefined;
      i++; // skip ':'

      const val = parseValue(depth);
      if (val === undefined) return undefined;
      obj[key] = val;

      skipWsAndComments();
      if (src[i] === ',') {
        i++;
      } else if (src[i] === '}') {
        i++;
        return obj;
      } else {
        return undefined;
      }
    }
    return undefined;
  }

  skipWsAndComments();
  const value = parseValue(0);
  if (value === undefined) return null;
  return { value, endPos: i };
}

/**
 * Scores a candidate object to determine how likely it is to be a SCORM course payload.
 * @param {any} obj
 * @returns {number}
 */
function scoreCourseDataCandidate(obj) {
  if (!obj || typeof obj !== 'object') return 0;

  if (Array.isArray(obj)) {
    if (obj.length === 0) return 0;
    const first = obj[0];
    if (!first || typeof first !== 'object') return 0;
    const hasSlidesOrLessons = Boolean(
      first.slides ||
      first.topics ||
      first.lessons ||
      first.pages ||
      first.items ||
      first.screens
    );
    const hasTitle = Boolean(first.title || first.name || first.module_title);
    if (hasSlidesOrLessons && hasTitle) return 50 + obj.length * 10;
    if (hasTitle && (first.content || first.html || first.body || first.text)) {
      return 20 + obj.length * 5;
    }
    return 0;
  }

  let score = 0;
  const mods =
    obj.modules ||
    obj.chapters ||
    obj.units ||
    obj.sections ||
    obj.lessons ||
    obj.course?.modules;
  if (Array.isArray(mods) && mods.length > 0) {
    score += 100 + mods.length * 15;
    const first = mods[0];
    if (first && typeof first === 'object') {
      if (
        first.title ||
        first.name ||
        first.module_title ||
        first.lesson_title
      ) {
        score += 30;
      }
      if (
        Array.isArray(
          first.slides ||
            first.topics ||
            first.lessons ||
            first.pages ||
            first.items ||
            first.screens
        )
      ) {
        score += 60;
      }
    }
  }
  if (obj.title || obj.courseTitle || obj.course_title) score += 15;
  if (obj.finalExam || obj.final_exam) score += 10;
  return score;
}

/**
 * Scans JS/JSON/HTML files inside a SCORM 1.2 ZIP for structured course data
 * (handles React/Vite/Webpack bundles, data.js, course.json, Articulate Rise base64, etc.).
 *
 * @param {JSZip} zip
 * @returns {Promise<object|null>}
 */
export async function extractCourseDataFromZip(zip) {
  const candidates = [];

  const fileEntries = [];
  zip.forEach((relPath, file) => {
    if (file.dir) return;
    if (/\.(json|js|mjs|html?)$/i.test(relPath)) {
      // Skip obvious SCORM API wrapper / vendor files
      if (
        /(?:^|\/)(?:scormdriver|apiwrapper|lms|jquery|bootstrap|polyfill)/i.test(
          relPath
        )
      ) {
        return;
      }
      fileEntries.push({ relPath, file });
    }
  });

  // Prioritize .json and data.js / course.js / assets/*.js
  fileEntries.sort((a, b) => {
    const scorePath = (p) => {
      if (/course.*\.json$|data.*\.json$/i.test(p)) return 0;
      if (/\.json$/i.test(p)) return 1;
      if (/(?:course|data|content|lessons|modules).*\.js$/i.test(p)) return 2;
      if (/\.js$/i.test(p)) return 3;
      return 4;
    };
    return scorePath(a.relPath) - scorePath(b.relPath);
  });

  for (const { relPath, file } of fileEntries) {
    const text = await file.async('string');
    if (!text || text.length < 30) continue;

    // 1. Direct JSON file
    if (/\.json$/i.test(relPath)) {
      try {
        const parsed = JSON.parse(text);
        const s = scoreCourseDataCandidate(parsed);
        if (s > 0) candidates.push({ data: parsed, score: s });
      } catch {
        // Ignore non-JSON
      }
      continue;
    }

    // 2. Base64-encoded JSON (e.g. Articulate Rise deserialize("..."))
    const b64Regex =
      /(?:atob|deserialize)\(\s*["']([A-Za-z0-9+/=]{100,})["']\s*\)/g;
    let b64Match;
    while ((b64Match = b64Regex.exec(text)) !== null) {
      try {
        const decoded = decodeBase64Utf8(b64Match[1]);
        const parsed = JSON.parse(decoded);
        const s = scoreCourseDataCandidate(parsed);
        if (s > 0) candidates.push({ data: parsed, score: s });
      } catch {
        // Ignore invalid base64 JSON
      }
    }

    // 3. JSON.parse("...") / JSON.parse('...')
    const jpRegex = /JSON\.parse\(\s*(["'])/g;
    let jpMatch;
    while ((jpMatch = jpRegex.exec(text)) !== null) {
      const strStart = jpMatch.index + jpMatch[0].length - 1;
      const parsedStr = parseJsDataLiteral(text, strStart);
      if (parsedStr && typeof parsedStr.value === 'string') {
        try {
          const parsed = JSON.parse(parsedStr.value);
          const s = scoreCourseDataCandidate(parsed);
          if (s > 0) candidates.push({ data: parsed, score: s });
        } catch {
          // Ignore
        }
      }
    }

    // 4. JS Object / Array literals containing modules/chapters/lessons/slides
    const propRegex =
      /(?:["']?(?:modules|chapters|units|lessons)["']?\s*:\s*\[)/g;
    let propMatch;
    while ((propMatch = propRegex.exec(text)) !== null) {
      const colonIdx = text.indexOf(':', propMatch.index);
      const bracketIdx = text.indexOf('[', colonIdx);
      if (bracketIdx === -1) continue;

      // Try walking back to the enclosing '{' (within 400 chars) to capture title + modules
      let parsedObj = null;
      const searchStart = Math.max(0, propMatch.index - 400);
      for (let k = propMatch.index - 1; k >= searchStart; k--) {
        if (text[k] === '{') {
          const attempt = parseJsDataLiteral(text, k);
          if (attempt && attempt.value && typeof attempt.value === 'object') {
            const s = scoreCourseDataCandidate(attempt.value);
            if (s > 0) {
              parsedObj = attempt.value;
              candidates.push({ data: parsedObj, score: s });
              break;
            }
          }
        }
      }

      // Fallback: parse just the array [...] itself
      if (!parsedObj) {
        const arrAttempt = parseJsDataLiteral(text, bracketIdx);
        if (arrAttempt && Array.isArray(arrAttempt.value)) {
          const s = scoreCourseDataCandidate(arrAttempt.value);
          if (s > 0) {
            // Try to grab a nearby title
            const nearbySlice = text.slice(
              Math.max(0, propMatch.index - 300),
              propMatch.index
            );
            const titleMatch = nearbySlice.match(
              /(?:courseTitle|course_title|title)\s*:\s*["']([^"']{3,120})["']/
            );
            candidates.push({
              data: {
                title: titleMatch ? titleMatch[1] : '',
                modules: arrAttempt.value,
              },
              score: s,
            });
          }
        }
      }
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].data;
}

/**
 * Extracts quiz questions from HTML form/DOM structures (e.g. radio inputs or .question blocks)
 * in addition to standard text-based quiz parsing.
 * @param {string} bodyHtml
 * @param {string} idPrefix
 * @returns {Array<object>}
 */
function extractScormQuizQuestions(bodyHtml, idPrefix = 'q') {
  const textParsed = parseQuizFromHtml(bodyHtml, idPrefix);
  if (textParsed && textParsed.length > 0) {
    return textParsed;
  }

  const questions = [];
  const blockRegex =
    /<(?:div|fieldset|section)[^>]*class\s*=\s*["'][^"']*(?:question|quiz-item|mcq)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|fieldset|section)>/gi;

  let match;
  let qIdx = 0;
  while ((match = blockRegex.exec(bodyHtml)) !== null) {
    const block = match[1];
    const promptMatch = block.match(
      /<(?:h[1-6]|p|legend|div)[^>]*>([\s\S]*?)<\/(?:h[1-6]|p|legend|div)>/i
    );
    const questionText = promptMatch
      ? promptMatch[1].replace(/<[^>]+>/g, '').trim()
      : '';

    const options = [];
    let correctId = 'A';
    const optRegex = /<label[^>]*>([\s\S]*?)<\/label>/gi;
    let optMatch;
    let optIdx = 0;
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];

    while ((optMatch = optRegex.exec(block)) !== null && optIdx < 6) {
      const labelHtml = optMatch[0];
      const optText = optMatch[1].replace(/<[^>]+>/g, '').trim();
      if (!optText) continue;
      const letter = letters[optIdx];
      options.push({ id: letter, text: optText });
      if (
        /data-correct\s*=\s*["']true["']|class\s*=\s*["'][^"']*correct[^"']*["']|checked/i.test(
          labelHtml
        )
      ) {
        correctId = letter;
      }
      optIdx++;
    }

    if (questionText && options.length >= 2) {
      qIdx++;
      questions.push(
        normalizeQuizQuestion(
          {
            id: `${idPrefix}_${qIdx}`,
            question: questionText,
            options,
            correctAnswer: correctId,
            correct_answer: correctId,
            explanation: '',
          },
          `${idPrefix}_${qIdx}`
        )
      );
    }
  }

  return questions;
}

/**
 * Splits a single HTML document into multiple sections if it contains
 * explicit <section> blocks or multiple <h2> headings with content.
 * @param {string} bodyHtml
 * @param {string} fallbackTitle
 * @returns {Array<{ title: string, html: string }>}
 */
function splitHtmlIntoSections(bodyHtml, fallbackTitle) {
  const clean = (bodyHtml || '').trim();
  if (!clean) return [];

  const sectionMatches = [];
  const secRegex =
    /<section[^>]*>([\s\S]*?)<\/section>|<div[^>]*class\s*=\s*["'][^"']*\b(?:slide|topic|scorm-page)\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi;
  let secMatch;
  while ((secMatch = secRegex.exec(clean)) !== null) {
    const inner = (secMatch[1] ?? secMatch[2] ?? '').trim();
    if (inner.replace(/<[^>]+>/g, '').trim().length > 0) {
      const hMatch = inner.match(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i);
      const secTitle = hMatch
        ? hMatch[1].replace(/<[^>]+>/g, '').trim()
        : `${fallbackTitle} (${sectionMatches.length + 1})`;
      sectionMatches.push({ title: secTitle, html: inner });
    }
  }
  if (sectionMatches.length >= 2) {
    return sectionMatches;
  }

  const h2Parts = clean.split(/(?=<h2\b[^>]*>)/i).filter((p) => p.trim());
  if (h2Parts.length >= 2) {
    const sections = [];
    for (const part of h2Parts) {
      const h2Match = part.match(/^<h2[^>]*>([\s\S]*?)<\/h2>/i);
      const plain = part.replace(/<[^>]+>/g, '').trim();
      if (!plain) continue;
      const title = h2Match
        ? h2Match[1].replace(/<[^>]+>/g, '').trim()
        : fallbackTitle;
      sections.push({ title: title || fallbackTitle, html: part });
    }
    if (sections.length >= 2) {
      return sections;
    }
  }

  return [{ title: fallbackTitle, html: clean }];
}

/**
 * Sanitizes a slide or lesson title into a safe, clean filename.
 * @param {string} name
 * @param {string} [fallback='image']
 * @returns {string}
 */
export function sanitizeMediaFileName(name, fallback = 'image') {
  const cleaned = (name || '')
    .replace(/<[^>]+>/g, '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || fallback).slice(0, 120);
}

/**
 * Infers image MIME type and file extension from a path or filename.
 * @param {string} path
 * @returns {{ ext: string, mimeType: string }}
 */
function getImageMetaFromPath(path) {
  const match = (path || '').match(
    /\.(jpe?g|png|webp|gif|svg|avif)(?:[?#].*)?$/i
  );
  const rawExt = match ? match[1].toLowerCase() : 'jpg';
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const mimeMap = {
    jpg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    avif: 'image/avif',
  };
  return { ext, mimeType: mimeMap[ext] || 'image/jpeg' };
}

/**
 * Looks up an image file in the SCORM ZIP by exact path, relative path, or basename.
 * @param {JSZip} zip
 * @param {string} imgRef
 * @param {string} [basePrefix='']
 * @returns {{ relPath: string, file: object } | null}
 */
function findImageInZip(zip, imgRef, basePrefix = '') {
  if (!imgRef || typeof imgRef !== 'string') return null;
  if (/^(?:data:|https?:\/\/|blob:)/i.test(imgRef.trim())) return null;

  const cleanRef = imgRef
    .split('#')[0]
    .split('?')[0]
    .replace(/^\.?\//, '')
    .replace(/\\/g, '/')
    .trim();
  if (!cleanRef) return null;

  const candidates = [];
  if (basePrefix) candidates.push(`${basePrefix}${cleanRef}`.toLowerCase());
  candidates.push(cleanRef.toLowerCase());

  let exactMatch = null;
  let suffixMatch = null;
  const baseName = cleanRef.split('/').pop().toLowerCase();

  zip.forEach((relPath, file) => {
    if (file.dir) return;
    const lower = relPath.toLowerCase();
    if (!exactMatch && candidates.includes(lower)) {
      exactMatch = { relPath, file };
    } else if (
      !suffixMatch &&
      (lower.endsWith(`/${cleanRef.toLowerCase()}`) ||
        lower.split('/').pop() === baseName)
    ) {
      suffixMatch = { relPath, file };
    }
  });

  return exactMatch || suffixMatch;
}

/**
 * Strips a leading <h1> or <h2> from HTML if it duplicates the slide title.
 * @param {string} html
 * @param {string} slideTitle
 * @returns {string}
 */
function stripDuplicateSlideTitle(html, slideTitle) {
  if (!html || !slideTitle) return html || '';
  const normTitle = slideTitle.replace(/\s+/g, ' ').trim().toLowerCase();
  return html.replace(
    /^\s*<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>\s*/i,
    (full, inner) => {
      const normInner = inner
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      if (
        normInner === normTitle ||
        normInner.includes(normTitle) ||
        normTitle.includes(normInner)
      ) {
        return '';
      }
      return full;
    }
  );
}

/**
 * Converts plain text (including newline-separated `- ` / `• ` / `1. ` lists,
 * or multi-line recap/objectives) into semantic HTML (<p>, <ul>, <ol>).
 * @param {string} text
 * @param {object} [opts={}] - { treatLinesAsBullets: boolean }
 * @returns {string}
 */
function plainTextToStructuredHtml(text, opts = {}) {
  const lines = (text || '').split(/\r?\n/);
  const blocks = [];
  let listType = null; // 'ul' | 'ol' | null
  let listItems = [];

  function flushList() {
    if (listType && listItems.length > 0) {
      const inner = listItems.map((item) => `<li>${item}</li>`).join('');
      blocks.push(`<${listType}>${inner}</${listType}>`);
    }
    listType = null;
    listItems = [];
  }

  const nonEmptyLines = lines.map((l) => l.trim()).filter(Boolean);
  const hasExplicitBullets = nonEmptyLines.some((l) =>
    /^(?:[-•*✓✔]|\d+[.)])\s+/.test(l)
  );

  // Detect 2-4 "Title: Description" card lines (without bullet prefixes) -> render as side-by-side cards
  const isCardPairLines =
    !hasExplicitBullets &&
    !opts.treatLinesAsBullets &&
    nonEmptyLines.length >= 2 &&
    nonEmptyLines.length <= 4 &&
    nonEmptyLines.every((l) => {
      const idx = l.indexOf(':');
      return idx > 1 && idx <= 50 && !/^https?:/i.test(l) && idx < l.length - 2;
    });

  if (isCardPairLines) {
    const cardsHtml = nonEmptyLines
      .map((l) => {
        const idx = l.indexOf(':');
        const cTitle = l.slice(0, idx).trim();
        const cBody = l.slice(idx + 1).trim();
        return `<div class="bg-white border border-[#E6E2D6] rounded-xl p-5 shadow-xs border-b-[3px] border-r-[3px] border-b-[#0D4F6B] border-r-[#0D4F6B]"><div class="font-bold text-[#0F2C4C] text-[15px] mb-1.5">${cTitle}</div><div class="text-slate-700 text-[14px] leading-relaxed">${cBody}</div></div>`;
      })
      .join('');
    return `<div class="grid grid-cols-1 sm:grid-cols-2 gap-4 my-3">${cardsHtml}</div>`;
  }

  const autoBullets =
    !hasExplicitBullets &&
    opts.treatLinesAsBullets &&
    nonEmptyLines.length >= 2 &&
    nonEmptyLines.every((l) => l.length <= 200);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }

    const bulletMatch = line.match(/^(?:[-•*✓✔])\s+(.+)$/);
    if (bulletMatch) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      listItems.push(bulletMatch[1].trim());
      continue;
    }

    const numMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (numMatch) {
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      listItems.push(numMatch[1].trim());
      continue;
    }

    if (autoBullets) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      listItems.push(line);
      continue;
    }

    flushList();
    blocks.push(`<p>${line}</p>`);
  }

  flushList();
  return blocks.join('\n');
}

/**
 * Styles plain <ul><li> and <ol><li> lists with Tailwind checkmark / term-dot / numbered SVG badges
 * matching the SCORM slide design.
 * @param {string} html
 * @returns {string}
 */
function enhanceHtmlWithCheckmarkBullets(html) {
  if (!html) return '';
  const checkSvg =
    '<svg class="w-5 h-5 shrink-0 mt-0.5 text-[#0D7A8C]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M8.5 12.5l2.5 2.5 5-5" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';

  // Convert any <p> containing newline-separated "- " bullet lines into <ul><li> first
  let out = html.replace(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi, (full, inner) => {
    const textOnly = inner.replace(/<br\s*\/?>/gi, '\n');
    if (/(?:^|\n)\s*[-•*✓✔]\s+/m.test(textOnly)) {
      return plainTextToStructuredHtml(textOnly);
    }
    return full;
  });

  out = out.replace(/<ul(?:\s[^>]*)?>([\s\S]*?)<\/ul>/gi, (_, inner) => {
    const items = [];
    const liRegex = /<li(?:\s[^>]*)?>([\s\S]*?)<\/li>/gi;
    let m;
    while ((m = liRegex.exec(inner)) !== null) {
      const text = m[1].trim();
      if (text) items.push(text);
    }
    if (items.length === 0) return '';
    return `<ul class="space-y-3.5 list-none pl-0 my-3">${items
      .map((item) => {
        const plainItem = item.replace(/<[^>]+>/g, '').trim();
        const colonIdx = plainItem.indexOf(':');
        if (
          colonIdx > 1 &&
          colonIdx <= 55 &&
          !/^https?:/i.test(plainItem) &&
          colonIdx < plainItem.length - 2
        ) {
          const term = plainItem.slice(0, colonIdx).trim();
          const desc = plainItem.slice(colonIdx + 1).trim();
          return `<li class="flex items-start gap-3"><span class="w-2.5 h-2.5 rounded-full bg-[#0D7A8C] shrink-0 mt-2"></span><div><div class="font-bold text-[#0F2C4C] text-[15px] leading-snug">${term}</div><div class="text-slate-700 text-[14px] leading-relaxed mt-0.5">${desc}</div></div></li>`;
        }
        return `<li class="flex items-start gap-3 text-slate-700 text-[15px] leading-relaxed">${checkSvg}<span>${item}</span></li>`;
      })
      .join('')}</ul>`;
  });

  out = out.replace(/<ol(?:\s[^>]*)?>([\s\S]*?)<\/ol>/gi, (_, inner) => {
    const items = [];
    const liRegex = /<li(?:\s[^>]*)?>([\s\S]*?)<\/li>/gi;
    let m;
    while ((m = liRegex.exec(inner)) !== null) {
      const text = m[1].trim();
      if (text) items.push(text);
    }
    if (items.length === 0) return '';
    return `<ol class="space-y-3 list-none pl-0 my-3">${items
      .map(
        (item, idx) =>
          `<li class="flex items-start gap-3 text-slate-700 text-[15px] leading-relaxed"><span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#0D7A8C] text-white text-xs font-bold shrink-0 mt-0.5">${idx + 1}</span><span>${item}</span></li>`
      )
      .join('')}</ol>`;
  });

  return out;
}

/**
 * Wraps slide content + optional left/right image in a clean Tailwind card layout
 * (without duplicating the slide title, since TOC already provides it).
 *
 * @param {object} params
 * @returns {string}
 */
export function formatScormTailwindSlideHtml({
  bodyHtml,
  slideTitle = '',
  imageSrc = '',
  imagePosition = 'right',
}) {
  const withoutDupTitle = stripDuplicateSlideTitle(bodyHtml, slideTitle);
  const styledContent = enhanceHtmlWithCheckmarkBullets(withoutDupTitle)
    .replace(
      /<p(?:\s[^>]*)?>/gi,
      '<p class="text-slate-700 text-[15px] leading-relaxed mb-3">'
    )
    .replace(
      /<h3(?:\s[^>]*)?>/gi,
      '<h3 class="text-lg font-bold text-[#0F2C4C] mb-2">'
    );

  const contentCol = `<div class="lg:col-span-7 space-y-3">${styledContent}</div>`;

  if (!imageSrc) {
    return `<div class="bg-[#FAF8F2] border border-[#E6E2D6] rounded-2xl p-6 sm:p-8">${styledContent}</div>`;
  }

  const safeAlt = (slideTitle || 'Slide visual').replace(/"/g, '&quot;');
  const imageCol = `<div class="lg:col-span-5"><div class="rounded-2xl overflow-hidden shadow-md border-b-4 border-r-4 border-[#0D4F6B] bg-white"><img src="${imageSrc}" alt="${safeAlt}" class="w-full h-auto object-cover rounded-xl" /></div></div>`;

  const gridInner =
    imagePosition === 'left'
      ? `${imageCol}${contentCol}`
      : `${contentCol}${imageCol}`;

  return `<div class="bg-[#FAF8F2] border border-[#E6E2D6] rounded-2xl p-6 sm:p-8"><div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">${gridInner}</div></div>`;
}

/**
 * Builds a downloadable ZIP (Uint8Array) of extracted SCORM images organized as:
 *   <Course Name>/<Lesson Folder>/<Slide Title>.<ext>
 * (or <Slide Title>.<ext> when exporting a single lessonId chunk).
 *
 * @param {Array<object>} extractedImages
 * @param {object} [options={}] - { lessonId, courseTitle }
 * @returns {Promise<Uint8Array>}
 */
export async function buildLessonImagesZip(extractedImages = [], options = {}) {
  const zip = new JSZip();
  const targetImages = options.lessonId
    ? extractedImages.filter((img) => img.lessonId === options.lessonId)
    : extractedImages;

  const courseFolder = sanitizeMediaFileName(
    options.courseTitle || targetImages[0]?.courseTitle || 'SCORM_Course',
    'SCORM_Course'
  );
  const usedPaths = new Set();

  for (const img of targetImages) {
    if (!img || !img.data) continue;
    const lessonFolder = sanitizeMediaFileName(
      img.lessonFolderName || img.lessonTitle || img.lessonId,
      'Lesson'
    );
    const baseName = sanitizeMediaFileName(img.slideTitle || 'Slide', 'Slide');
    const ext = img.ext || 'jpg';

    let filePath = options.lessonId
      ? `${lessonFolder}/${baseName}.${ext}`
      : `${courseFolder}/${lessonFolder}/${baseName}.${ext}`;

    let counter = 2;
    while (usedPaths.has(filePath.toLowerCase())) {
      filePath = options.lessonId
        ? `${lessonFolder}/${baseName} (${counter}).${ext}`
        : `${courseFolder}/${lessonFolder}/${baseName} (${counter}).${ext}`;
      counter++;
    }
    usedPaths.add(filePath.toLowerCase());
    zip.file(filePath, img.data);
  }

  return await zip.generateAsync({ type: 'uint8array' });
}

/**
 * Builds a single LMS topic object from normalized HTML.
 */
function buildTopicFromHtml({
  id,
  title,
  html,
  lessonId,
  moduleId,
  narration = '',
  durationOverride = 0,
  imageSrc = '',
  imagePosition = 'right',
  useTailwindSlide = true,
  stripImages = false,
  preserveTailwind = true,
}) {
  const slideHtml = useTailwindSlide
    ? formatScormTailwindSlideHtml({
        bodyHtml: html,
        slideTitle: title,
        imageSrc: stripImages ? '' : imageSrc,
        imagePosition,
      })
    : stripDuplicateSlideTitle(html, title);

  const normalizedHtml = normalizeHtmlContent(slideHtml, {
    stripImages,
    preserveTailwind,
    topicTitle: title,
  });
  const wrappedHtml = wrapInLmsContainer(normalizedHtml, {
    stripImages,
    preserveTailwind,
  });
  const plainText = wrappedHtml.replace(/<[^>]+>/g, ' ').trim();
  const calcDuration = plainText ? calculateTopicDuration(plainText) : 30;
  const duration = Math.max(30, Number(durationOverride) || calcDuration);

  return {
    id,
    name: title || 'Topic',
    headingContent: title || 'Topic',
    selectedTemplate: 0,
    lessonId,
    moduleId,
    slide_type: !stripImages && imageSrc ? 'image' : 'content',
    allocated_duration_seconds: duration,
    topicDuration: duration,
    image_source: !stripImages && imageSrc ? imageSrc : '',
    image_code: '',
    image_prompt: '',
    has_embedded_image: Boolean(!stripImages && imageSrc),
    datatime: '0',
    captions: [],
    narration_script: narration || '',
    leftDiv: {
      audio: { isAudio: false, audioURL: '', audioFile: '', audioName: '' },
      image: { isImage: false, imageURL: '', imageFile: '', imageName: '' },
      video: { isVideo: false, videoURL: '', videoFile: '', videoName: '' },
      width: 'col-12',
      editor: wrappedHtml,
      editorHtml: wrappedHtml,
      editorSaved: wrappedHtml,
      editorHtmlSaved: wrappedHtml,
      captureTime: [],
      mediaDuration: 0,
      isEditorSelected: true,
      mediaCurrentTime: 0,
    },
    rightDiv: {
      audio: { isAudio: false, audioURL: '', audioFile: '', audioName: '' },
      image: { isImage: false, imageURL: '', imageFile: '', imageName: '' },
      video: { isVideo: false, videoURL: '', videoFile: '', videoName: '' },
      width: 'col-12',
      editor: '',
      editorHtml: '',
      editorSaved: '',
      editorHtmlSaved: '',
      captureTime: [],
      mediaDuration: 0,
      isEditorSelected: false,
      mediaCurrentTime: 0,
    },
  };
}

/**
 * Extracts an image path/URL from any common SCORM slide property or embedded <img>.
 * @param {object} slide
 * @returns {string}
 */
function extractImageRefFromSlide(slide) {
  if (!slide || typeof slide !== 'object') return '';
  const candidates = [
    slide.image,
    slide.imageUrl,
    slide.image_url,
    slide.img,
    slide.imgSrc,
    slide.photo,
    slide.picture,
    slide.illustration,
    slide.figure,
    slide.visual,
    slide.media,
    slide.thumbnail,
    slide.asset,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
    if (c && typeof c === 'object') {
      const nested =
        c.src || c.url || c.href || c.path || c.file || c.image || c.img;
      if (typeof nested === 'string' && nested.trim()) return nested.trim();
    }
  }
  const htmlStr = slide.html || slide.content || slide.body || slide.copy || '';
  if (typeof htmlStr === 'string') {
    const imgMatch = htmlStr.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
    if (imgMatch?.[1]) return imgMatch[1].trim();
  }
  return '';
}

/**
 * Converts a structured JS/JSON slide object into HTML body content.
 */
function slideObjectToHtml(slide) {
  if (!slide || typeof slide !== 'object') return '';
  const parts = [];

  const rawContent =
    slide.html ||
    slide.content ||
    slide.body ||
    slide.copy ||
    slide.text ||
    slide.description ||
    slide.summary ||
    slide.lead ||
    '';

  const slideTitle = slide.title || slide.name || slide.heading || '';
  const slideType = (
    slide.type ||
    slide.template ||
    slide.layout ||
    ''
  ).toLowerCase();
  const treatLinesAsBullets =
    /recap|objective|summary|checklist|takeaway|list|bullet/i.test(
      `${slideTitle} ${slideType}`
    );

  if (typeof rawContent === 'string' && rawContent.trim()) {
    if (/<[a-z][\s\S]*>/i.test(rawContent)) {
      parts.push(rawContent);
    } else {
      parts.push(
        plainTextToStructuredHtml(rawContent, { treatLinesAsBullets })
      );
    }
  } else if (Array.isArray(rawContent)) {
    const listItems = rawContent
      .map((item) =>
        typeof item === 'string' ? item : item?.text || item?.title || ''
      )
      .filter(Boolean);
    if (listItems.length > 0) {
      parts.push(
        `<ul>${listItems.map((li) => `<li>${li}</li>`).join('')}</ul>`
      );
    }
  }

  if (Array.isArray(slide.paragraphs)) {
    for (const p of slide.paragraphs) {
      if (typeof p === 'string' && p.trim()) parts.push(`<p>${p.trim()}</p>`);
    }
  }

  const bullets =
    slide.bullets ||
    slide.points ||
    slide.objectives ||
    slide.keyPoints ||
    slide.items ||
    slide.list;
  if (Array.isArray(bullets) && bullets.length > 0) {
    const items = bullets
      .map((b) =>
        typeof b === 'string'
          ? b
          : b?.text || b?.title || b?.label || b?.body || ''
      )
      .filter(Boolean);
    if (items.length > 0) {
      parts.push(`<ul>${items.map((li) => `<li>${li}</li>`).join('')}</ul>`);
    }
  }

  const cards = slide.cards || slide.steps || slide.sections || slide.columns;
  if (Array.isArray(cards) && cards.length > 0) {
    const structuredCards = cards.filter(
      (c) => c && typeof c === 'object' && (c.title || c.heading || c.label)
    );
    if (structuredCards.length >= 2 && structuredCards.length <= 4) {
      parts.push(
        `<div class="grid grid-cols-1 sm:grid-cols-2 gap-4 my-3">${structuredCards
          .map((c) => {
            const cTitle = c.title || c.heading || c.label || '';
            const cBody = c.body || c.content || c.text || c.description || '';
            return `<div class="bg-white border border-[#E6E2D6] rounded-xl p-4 shadow-xs border-b-2 border-r-2 border-b-[#0D4F6B] border-r-[#0D4F6B]"><div class="font-bold text-[#0F2C4C] text-[15px] mb-1.5">${cTitle}</div><div class="text-slate-700 text-[14px] leading-relaxed">${cBody}</div></div>`;
          })
          .join('')}</div>`
      );
    } else {
      for (const c of cards) {
        if (typeof c === 'string') {
          parts.push(`<p>${c}</p>`);
        } else if (c && typeof c === 'object') {
          const cTitle = c.title || c.heading || c.label || '';
          const cBody = c.body || c.content || c.text || c.description || '';
          if (cTitle) parts.push(`<h3>${cTitle}</h3>`);
          if (cBody) parts.push(`<p>${cBody}</p>`);
        }
      }
    }
  }

  const transcript =
    slide.transcript ||
    slide.narration ||
    slide.audioTranscript ||
    slide.voiceover ||
    slide.notes ||
    '';
  if (
    parts.length === 0 &&
    typeof transcript === 'string' &&
    transcript.trim()
  ) {
    parts.push(`<p>${transcript.trim()}</p>`);
  }

  return parts.join('\n');
}

/**
 * Normalizes a JS/JSON question object into LMS quiz question format.
 */
function normalizeExtractedQuestion(q, id) {
  if (!q || typeof q !== 'object') return null;
  const questionText =
    q.question || q.prompt || q.text || q.stem || q.title || '';
  if (!questionText) return null;

  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
  const rawOpts = q.options || q.choices || q.answers || [];
  let correctAnswer = q.correct_answer || q.correctAnswer || '';

  const options = rawOpts.slice(0, 6).map((opt, idx) => {
    const letter = letters[idx];
    if (typeof opt === 'string') {
      return { id: letter, text: opt };
    }
    const optText = opt?.text || opt?.label || opt?.value || '';
    if (opt?.isCorrect || opt?.correct) {
      correctAnswer = letter;
    }
    return { id: letter, text: optText };
  });

  if (typeof correctAnswer === 'number' && letters[correctAnswer]) {
    correctAnswer = letters[correctAnswer];
  } else if (typeof q.correctIndex === 'number' && letters[q.correctIndex]) {
    correctAnswer = letters[q.correctIndex];
  } else if (typeof q.answerIndex === 'number' && letters[q.answerIndex]) {
    correctAnswer = letters[q.answerIndex];
  }

  return normalizeQuizQuestion(
    {
      id,
      question: questionText,
      options,
      correctAnswer: correctAnswer || 'A',
      correct_answer: correctAnswer || 'A',
      explanation: q.explanation || q.rationale || q.feedback || '',
    },
    id
  );
}

/**
 * Converts extracted JS/JSON course data into { courseTitle, modules, final_exam, extractedImages }.
 */
async function convertExtractedDataToParsedCourse(
  extracted,
  fallbackTitle,
  zip,
  basePrefix,
  options = {}
) {
  const stripImages = options.stripImages === true;
  const includeQuizzes = options.includeQuizzes !== false;
  const preserveTailwind = options.preserveTailwind !== false;

  const rootObj = Array.isArray(extracted)
    ? { title: fallbackTitle, modules: extracted }
    : extracted.course && typeof extracted.course === 'object'
      ? extracted.course
      : extracted;

  const courseTitle =
    options.overrides?.course_title ||
    rootObj.course_title ||
    rootObj.courseTitle ||
    rootObj.title ||
    rootObj.name ||
    fallbackTitle;

  const rawModules =
    rootObj.modules ||
    rootObj.chapters ||
    rootObj.units ||
    rootObj.sections ||
    (Array.isArray(rootObj.lessons)
      ? [{ title: courseTitle, lessons: rootObj.lessons }]
      : Array.isArray(rootObj.slides)
        ? [{ title: courseTitle, slides: rootObj.slides }]
        : []);

  const singleModuleLessons = [];
  const extractedImages = [];
  let finalExamQuestions = [];
  let finalExamTitle = 'Comprehensive Final Exam';

  // Extract root-level final exam if present
  const rootExam = rootObj.final_exam || rootObj.finalExam;
  if (rootExam && Array.isArray(rootExam.questions)) {
    finalExamTitle = rootExam.title || finalExamTitle;
    finalExamQuestions = rootExam.questions
      .map((q, idx) => normalizeExtractedQuestion(q, `fe_q_${idx + 1}`))
      .filter(Boolean);
  }

  // Flatten SCORM modules/lessons into sequential Lessons inside 1 Module named after courseTitle
  for (let mIdx = 0; mIdx < rawModules.length; mIdx++) {
    const mod = rawModules[mIdx];
    if (!mod || typeof mod !== 'object') continue;
    const rawModTitle =
      mod.module_title ||
      mod.moduleTitle ||
      mod.title ||
      mod.name ||
      `Lesson ${mIdx + 1}`;

    if (isFinalExamHeading(rawModTitle)) {
      const modQs = mod.questions || mod.slides?.[0]?.questions || [];
      const normQs = modQs
        .map((q, idx) => normalizeExtractedQuestion(q, `fe_q_${idx + 1}`))
        .filter(Boolean);
      if (normQs.length > 0) {
        finalExamTitle = rawModTitle;
        finalExamQuestions.push(...normQs);
        continue;
      }
    }

    const rawLessons = Array.isArray(mod.lessons)
      ? mod.lessons
      : [
          {
            lesson_title: rawModTitle.replace(/^\d+\.\s*/, '').trim(),
            slides:
              mod.slides ||
              mod.topics ||
              mod.pages ||
              mod.items ||
              mod.screens ||
              [],
            questions: mod.questions || mod.knowledge_check || [],
          },
        ];

    for (let lIdx = 0; lIdx < rawLessons.length; lIdx++) {
      const les = rawLessons[lIdx];
      if (!les || typeof les !== 'object') continue;
      const lessonNum = singleModuleLessons.length + 1;
      const lesId = `les_0_${lessonNum}`;
      const rawLesTitle =
        les.lesson_title ||
        les.lessonTitle ||
        les.title ||
        les.name ||
        `Lesson ${lessonNum}`;
      const cleanLesTitle = rawLesTitle
        .replace(/^(?:lesson|module)\s*\d*[:.\s_-]*/i, '')
        .replace(/^\d+\.\s*/, '')
        .trim();
      const lesTitle = `Lesson ${lessonNum}: ${cleanLesTitle || rawLesTitle}`;

      const topics = [];
      const knowledgeCheck = [];

      if (Array.isArray(les.questions)) {
        les.questions.forEach((q, qIdx) => {
          const nq = normalizeExtractedQuestion(
            q,
            `q_0_${lessonNum}_${qIdx + 1}`
          );
          if (nq) knowledgeCheck.push(nq);
        });
      }

      const rawSlides =
        les.slides || les.topics || les.pages || les.items || les.screens || [];
      for (let sIdx = 0; sIdx < rawSlides.length; sIdx++) {
        const slide = rawSlides[sIdx];
        if (!slide || typeof slide !== 'object') continue;
        const slideTitle =
          slide.title ||
          slide.name ||
          slide.heading ||
          slide.slideTitle ||
          `Topic ${sIdx + 1}`;
        const slideType = (slide.type || slide.kind || '').toLowerCase();

        // Detect quiz questions ONLY if real options/questions exist in the SCORM data
        const directSlideQuestion =
          (Array.isArray(slide.options) && slide.options.length >= 2) ||
          (Array.isArray(slide.choices) && slide.choices.length >= 2)
            ? [
                {
                  question:
                    slide.question || slide.prompt || slide.stem || slideTitle,
                  options:
                    slide.options || slide.choices || slide.answers || [],
                  correctAnswer:
                    slide.correctAnswer ?? slide.correct_answer ?? slide.answer,
                  correctIndex: slide.correctIndex ?? slide.answerIndex,
                  explanation:
                    slide.explanation ||
                    slide.rationale ||
                    slide.feedback ||
                    '',
                },
              ]
            : null;

        const slideQs =
          slide.questions ||
          slide.quiz?.questions ||
          slide.knowledge_check ||
          directSlideQuestion ||
          (slideType === 'quiz' || slideType === 'knowledge_check'
            ? slide.items
            : null);

        const isFinalLesson =
          isFinalExamHeading(lesTitle) || isFinalExamHeading(slideTitle);

        if (
          includeQuizzes &&
          isFinalLesson &&
          Array.isArray(slideQs) &&
          slideQs.length > 0
        ) {
          if (isFinalExamHeading(slideTitle)) finalExamTitle = slideTitle;
          else if (isFinalExamHeading(lesTitle))
            finalExamTitle = cleanLesTitle || lesTitle;
          slideQs.forEach((q) => {
            const nq = normalizeExtractedQuestion(
              q,
              `fe_q_${finalExamQuestions.length + 1}`
            );
            if (nq) finalExamQuestions.push(nq);
          });
        } else if (
          includeQuizzes &&
          (directSlideQuestion ||
            isQuizHeading(slideTitle) ||
            slideType === 'quiz' ||
            slideType === 'knowledge_check' ||
            slideType === 'knowledge-check') &&
          Array.isArray(slideQs) &&
          slideQs.length > 0
        ) {
          slideQs.forEach((q) => {
            const nq = normalizeExtractedQuestion(
              q,
              `q_0_${lessonNum}_${knowledgeCheck.length + 1}`
            );
            if (nq) knowledgeCheck.push(nq);
          });
        }

        // Never skip a slide: if it has options, also render the options cleanly in the slide HTML!
        let html = slideObjectToHtml(slide);
        if (directSlideQuestion && directSlideQuestion[0]?.options?.length) {
          const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
          const optsHtml = directSlideQuestion[0].options
            .slice(0, 6)
            .map((opt, idx) => {
              const txt =
                typeof opt === 'string'
                  ? opt
                  : opt?.text || opt?.label || opt?.value || '';
              return `<div class="flex items-center gap-3 bg-white border border-[#E6E2D6] rounded-xl px-4 py-3 text-slate-800 text-[14px]"><span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#FAF8F2] border border-[#E6E2D6] text-[#0F2C4C] text-xs font-bold shrink-0">${letters[idx]}</span><span>${txt}</span></div>`;
            })
            .join('');
          html = `${html ? `${html}\n` : ''}<div class="space-y-2.5 my-2">${optsHtml}</div>`;
        }
        const narration =
          slide.transcript ||
          slide.narration ||
          slide.audioTranscript ||
          slide.voiceover ||
          '';
        const dur =
          Number(slide.duration || slide.audioDuration || slide.seconds) || 0;

        const topId = `top_0_${lessonNum}_${topics.length + 1}`;
        const rawImgRef = extractImageRefFromSlide(slide);
        const explicitPos =
          slide.imagePosition ||
          slide.image?.position ||
          slide.layout ||
          slide.align ||
          '';
        const imgPos = /left/i.test(explicitPos)
          ? 'left'
          : /right/i.test(explicitPos)
            ? 'right'
            : sIdx % 2 === 0
              ? 'right'
              : 'left';

        let resolvedImgSrc = rawImgRef;

        if (resolvedImgSrc && zip) {
          const foundZipImg = findImageInZip(zip, resolvedImgSrc, basePrefix);
          if (foundZipImg) {
            const imgBytes = await foundZipImg.file.async('uint8array');
            const { ext, mimeType } = getImageMetaFromPath(foundZipImg.relPath);
            const cleanSlideFileName = `${sanitizeMediaFileName(slideTitle, topId)}.${ext}`;
            extractedImages.push({
              courseTitle,
              moduleIndex: 0,
              moduleTitle: courseTitle,
              lessonIndex: lessonNum - 1,
              lessonId: lesId,
              lessonTitle: lesTitle,
              lessonFolderName: sanitizeMediaFileName(lesTitle, lesId),
              topicId: topId,
              slideTitle,
              fileName: cleanSlideFileName,
              ext,
              mimeType,
              zipPath: foundZipImg.relPath,
              data: imgBytes,
            });
            resolvedImgSrc = cleanSlideFileName;
          }
        }

        topics.push(
          buildTopicFromHtml({
            id: topId,
            title: slideTitle,
            html: html || `<p>${slideTitle}</p>`,
            lessonId: lesId,
            moduleId: 'mod_0',
            narration: typeof narration === 'string' ? narration : '',
            durationOverride: dur,
            imageSrc: resolvedImgSrc,
            imagePosition: imgPos,
            useTailwindSlide: true,
            stripImages,
            preserveTailwind,
          })
        );
      }

      if (topics.length > 0 || knowledgeCheck.length > 0) {
        singleModuleLessons.push({
          lesson_id: lesId,
          lesson_title: lesTitle,
          has_assessment_after: includeQuizzes && knowledgeCheck.length > 0,
          knowledge_check: includeQuizzes ? knowledgeCheck : [],
          topics,
        });
      }
    }
  }

  const modules =
    singleModuleLessons.length > 0
      ? [
          {
            module_id: 'mod_0',
            module_title: courseTitle,
            lessons: singleModuleLessons,
          },
        ]
      : [];

  const finalExamObj =
    includeQuizzes && finalExamQuestions.length > 0
      ? normalizeFinalExam({
          id: 'final_exam',
          title: finalExamTitle,
          passingScore: 80,
          timeLimit: Math.max(1800, finalExamQuestions.length * 120),
          questionCount: finalExamQuestions.length,
          questions: finalExamQuestions,
        })
      : null;

  return {
    courseTitle,
    modules,
    final_exam: finalExamObj,
    extractedImages,
  };
}

/**
 * Reads an item's HTML content from the ZIP, following up to 1 redirect if needed.
 */
async function readItemHtml(zip, basePrefix, item) {
  if (!item?.resource?.href) return { title: item?.title || '', bodyHtml: '' };
  let targetPath = resolveZipPath(
    basePrefix,
    item.resource.base,
    item.resource.href
  );
  let file = getZipFileCaseInsensitive(zip, targetPath);
  if (!file) return { title: item.title || '', bodyHtml: '' };

  let rawHtml = await file.async('string');
  let parts = extractHtmlParts(rawHtml);

  if (parts.redirectHref) {
    const dir = targetPath.includes('/')
      ? targetPath.slice(0, targetPath.lastIndexOf('/') + 1)
      : '';
    const redirectPath = resolveZipPath(dir, '', parts.redirectHref);
    const redirectFile = getZipFileCaseInsensitive(zip, redirectPath);
    if (redirectFile) {
      rawHtml = await redirectFile.async('string');
      parts = extractHtmlParts(rawHtml);
    }
  }

  return {
    title: item.title || parts.title || 'Untitled',
    bodyHtml: parts.bodyHtml,
  };
}

/**
 * Converts a SCORM 1.2 (.zip) package buffer to a validated LMS Course JSON.
 *
 * @param {ArrayBuffer|Buffer|Uint8Array} buffer - ZIP file buffer
 * @param {object} [options={}] - { fileName, stripImages, includeQuizzes, overrides }
 * @returns {Promise<{ courseJson: object, validation: object, parsedData: object }>}
 */
export async function convertScormToCourseJson(buffer, options = {}) {
  const zip = await JSZip.loadAsync(buffer);
  const manifestInfo = findManifestEntry(zip);

  if (!manifestInfo) {
    throw new Error(
      'Invalid SCORM 1.2 package: imsmanifest.xml not found in the ZIP archive.'
    );
  }

  const xmlText = await manifestInfo.entry.async('string');
  const manifest = parseImsManifest(xmlText);
  const basePrefix = manifestInfo.basePrefix;

  const fallbackCourseTitle = (options.fileName || 'SCORM Course')
    .replace(/\.zip$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  const courseTitle =
    options.overrides?.course_title ||
    manifest.courseTitle ||
    fallbackCourseTitle ||
    'SCORM Course';

  const stripImages = options.stripImages === true;
  const includeQuizzes = options.includeQuizzes !== false;
  const preserveTailwind = options.preserveTailwind !== false;

  const topItems = manifest.items || [];

  // Detect Single-SCO / SPA shell packages (e.g. React/Vite/Storyline/Rise)
  // where imsmanifest.xml only lists 1 item pointing to an empty <div id="root"> shell
  const isSingleScoManifest =
    topItems.length <= 1 &&
    (!topItems[0]?.children || topItems[0].children.length === 0);

  if (isSingleScoManifest) {
    const singleHtml = topItems[0]
      ? await readItemHtml(zip, basePrefix, topItems[0])
      : { bodyHtml: '' };
    const plainBody = (singleHtml.bodyHtml || '')
      .replace(/<[^>]+>/g, '')
      .trim();

    if (plainBody.length < 300) {
      const extractedData = await extractCourseDataFromZip(zip);
      if (extractedData) {
        const parsedData = await convertExtractedDataToParsedCourse(
          extractedData,
          courseTitle,
          zip,
          basePrefix,
          { ...options, stripImages, preserveTailwind }
        );
        if (parsedData.modules.length > 0) {
          const courseJson = buildCourseJson(parsedData, {
            ...(options.overrides || {}),
            course_title: parsedData.courseTitle,
            includeQuizzes,
            stripImages,
            preserveTailwind,
          });
          const validation = validateCourseJson(courseJson);
          return {
            courseJson,
            validation,
            parsedData,
            extractedImages: parsedData.extractedImages || [],
          };
        }
      }
    }
  }

  const modules = [];
  let finalExamQuestions = [];
  let finalExamTitle = 'Comprehensive Final Exam';

  async function processLessonItem(lessonItem, modId, lesId) {
    const topics = [];
    let knowledgeCheck = [];

    if (lessonItem.children && lessonItem.children.length > 0) {
      for (let tIdx = 0; tIdx < lessonItem.children.length; tIdx++) {
        const topicItem = lessonItem.children[tIdx];
        const { title, bodyHtml } = await readItemHtml(
          zip,
          basePrefix,
          topicItem
        );

        if (isFinalExamHeading(title)) {
          const qs = extractScormQuizQuestions(bodyHtml, 'fe_q');
          if (qs.length > 0) {
            finalExamTitle = title;
            finalExamQuestions = finalExamQuestions.concat(qs);
            continue;
          }
        }

        if (isQuizHeading(title)) {
          const qs = extractScormQuizQuestions(
            bodyHtml,
            `q_${lesId.replace(/^les_/, '')}`
          );
          if (qs.length > 0) {
            knowledgeCheck = knowledgeCheck.concat(qs);
            continue;
          }
        }

        const topId = `top_${modId.replace(/^mod_/, '')}_${lesId.replace(/^les_/, '')}_${topics.length + 1}`;
        topics.push(
          buildTopicFromHtml({
            id: topId,
            title,
            html: bodyHtml,
            lessonId: lesId,
            moduleId: modId,
            stripImages,
            preserveTailwind,
          })
        );
      }
    } else {
      const { title, bodyHtml } = await readItemHtml(
        zip,
        basePrefix,
        lessonItem
      );

      if (isFinalExamHeading(title)) {
        const qs = extractScormQuizQuestions(bodyHtml, 'fe_q');
        if (qs.length > 0) {
          finalExamTitle = title;
          finalExamQuestions = finalExamQuestions.concat(qs);
          return { topics: [], knowledgeCheck: [], isFinalExamOnly: true };
        }
      }

      if (isQuizHeading(title)) {
        const qs = extractScormQuizQuestions(
          bodyHtml,
          `q_${lesId.replace(/^les_/, '')}`
        );
        if (qs.length > 0) {
          return { topics: [], knowledgeCheck: qs, isQuizOnly: true };
        }
      }

      const sections = splitHtmlIntoSections(bodyHtml, title);
      for (let sIdx = 0; sIdx < sections.length; sIdx++) {
        const sec = sections[sIdx];
        if (isFinalExamHeading(sec.title)) {
          const qs = extractScormQuizQuestions(sec.html, 'fe_q');
          if (qs.length > 0) {
            finalExamTitle = sec.title;
            finalExamQuestions = finalExamQuestions.concat(qs);
            continue;
          }
        }
        if (isQuizHeading(sec.title)) {
          const qs = extractScormQuizQuestions(
            sec.html,
            `q_${lesId.replace(/^les_/, '')}`
          );
          if (qs.length > 0) {
            knowledgeCheck = knowledgeCheck.concat(qs);
            continue;
          }
        }
        const topId = `top_${modId.replace(/^mod_/, '')}_${lesId.replace(/^les_/, '')}_${topics.length + 1}`;
        topics.push(
          buildTopicFromHtml({
            id: topId,
            title: sec.title,
            html: sec.html,
            lessonId: lesId,
            moduleId: modId,
            stripImages,
            preserveTailwind,
          })
        );
      }
    }

    return { topics, knowledgeCheck };
  }

  const hasNestedModules = topItems.some(
    (item) => item.children && item.children.length > 0
  );

  if (hasNestedModules) {
    for (let mIdx = 0; mIdx < topItems.length; mIdx++) {
      const modItem = topItems[mIdx];
      const modId = `mod_${mIdx + 1}`;

      if (
        isFinalExamHeading(modItem.title) &&
        (!modItem.children || modItem.children.length === 0)
      ) {
        const { bodyHtml } = await readItemHtml(zip, basePrefix, modItem);
        const qs = extractScormQuizQuestions(bodyHtml, 'fe_q');
        if (qs.length > 0) {
          finalExamTitle = modItem.title;
          finalExamQuestions = finalExamQuestions.concat(qs);
          continue;
        }
      }

      const lessons = [];
      const childItems =
        modItem.children && modItem.children.length > 0
          ? modItem.children
          : [modItem];

      for (let lIdx = 0; lIdx < childItems.length; lIdx++) {
        const lesItem = childItems[lIdx];
        const lesId = `les_${mIdx + 1}_${lIdx + 1}`;
        const { topics, knowledgeCheck, isFinalExamOnly, isQuizOnly } =
          await processLessonItem(lesItem, modId, lesId);

        if (isFinalExamOnly) continue;
        if (isQuizOnly && lessons.length > 0) {
          lessons[lessons.length - 1].knowledge_check.push(...knowledgeCheck);
          lessons[lessons.length - 1].has_assessment_after = true;
          continue;
        }
        if (topics.length === 0 && knowledgeCheck.length === 0) continue;

        lessons.push({
          lesson_id: lesId,
          lesson_title: lesItem.title || `Lesson ${lIdx + 1}`,
          has_assessment_after: includeQuizzes && knowledgeCheck.length > 0,
          knowledge_check: includeQuizzes ? knowledgeCheck : [],
          topics,
        });
      }

      if (lessons.length > 0) {
        modules.push({
          module_id: modId,
          module_title: modItem.title || `Module ${mIdx + 1}`,
          lessons,
        });
      }
    }
  } else if (topItems.length > 0) {
    const modId = 'mod_1';
    const lessons = [];
    for (let lIdx = 0; lIdx < topItems.length; lIdx++) {
      const lesItem = topItems[lIdx];
      const lesId = `les_1_${lIdx + 1}`;
      const { topics, knowledgeCheck, isFinalExamOnly, isQuizOnly } =
        await processLessonItem(lesItem, modId, lesId);

      if (isFinalExamOnly) continue;
      if (isQuizOnly && lessons.length > 0) {
        lessons[lessons.length - 1].knowledge_check.push(...knowledgeCheck);
        lessons[lessons.length - 1].has_assessment_after = true;
        continue;
      }
      if (topics.length === 0 && knowledgeCheck.length === 0) continue;

      lessons.push({
        lesson_id: lesId,
        lesson_title: lesItem.title || `Lesson ${lIdx + 1}`,
        has_assessment_after: includeQuizzes && knowledgeCheck.length > 0,
        knowledge_check: includeQuizzes ? knowledgeCheck : [],
        topics,
      });
    }

    if (lessons.length > 0) {
      modules.push({
        module_id: modId,
        module_title:
          options.overrides?.module_title || `Module 1: ${courseTitle}`,
        lessons,
      });
    }
  }

  // Fallback if manifest had no usable HTML items
  if (modules.length === 0) {
    const htmlEntries = [];
    zip.forEach((relPath, file) => {
      if (!file.dir && /\.(html?|xhtml)$/i.test(relPath)) {
        htmlEntries.push({ relPath, file });
      }
    });
    htmlEntries.sort((a, b) => a.relPath.localeCompare(b.relPath));

    const fallbackTopics = [];
    for (let i = 0; i < htmlEntries.length; i++) {
      const { relPath, file } = htmlEntries[i];
      const rawHtml = await file.async('string');
      const { title, bodyHtml } = extractHtmlParts(rawHtml);
      const plain = bodyHtml.replace(/<[^>]+>/g, '').trim();
      if (!plain) continue;
      const cleanName =
        title ||
        relPath
          .split('/')
          .pop()
          .replace(/\.(html?|xhtml)$/i, '');
      fallbackTopics.push(
        buildTopicFromHtml({
          id: `top_1_1_${fallbackTopics.length + 1}`,
          title: cleanName,
          html: bodyHtml,
          lessonId: 'les_1_1',
          moduleId: 'mod_1',
          stripImages,
          preserveTailwind,
        })
      );
    }

    if (fallbackTopics.length > 0) {
      modules.push({
        module_id: 'mod_1',
        module_title:
          options.overrides?.module_title || `Module 1: ${courseTitle}`,
        lessons: [
          {
            lesson_id: 'les_1_1',
            lesson_title: options.overrides?.lesson_title || courseTitle,
            has_assessment_after: false,
            knowledge_check: [],
            topics: fallbackTopics,
          },
        ],
      });
    }
  }

  if (modules.length === 0) {
    throw new Error(
      'No readable HTML or JS course content found inside the SCORM 1.2 package.'
    );
  }

  const finalExamObj =
    includeQuizzes && finalExamQuestions.length > 0
      ? normalizeFinalExam({
          id: 'final_exam',
          title: finalExamTitle,
          passingScore: 80,
          timeLimit: Math.max(1800, finalExamQuestions.length * 120),
          questionCount: finalExamQuestions.length,
          questions: finalExamQuestions,
        })
      : null;

  const parsedData = {
    courseTitle,
    modules,
    final_exam: finalExamObj,
  };

  const courseJson = buildCourseJson(parsedData, {
    ...(options.overrides || {}),
    course_title: courseTitle,
    includeQuizzes,
    stripImages,
    preserveTailwind,
  });

  const validation = validateCourseJson(courseJson);

  return {
    courseJson,
    validation,
    parsedData,
  };
}

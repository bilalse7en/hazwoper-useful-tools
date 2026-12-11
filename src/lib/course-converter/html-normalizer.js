/**
 * html-normalizer.js
 *
 * Normalizes and sanitizes HTML from Word documents (mammoth) or PDFs into
 * clean, semantic, LMS-compliant HTML.
 *
 * Rules:
 * - Strips all class and style attributes from ALL HTML elements (including divs, p, lists, tables).
 * - Strips Word/Office junk: MsoNormal, style="mso-...", id attributes, empty spans, fonts.
 * - Preserves semantic formatting: <p>, <ul>, <ol>, <li>, <h2>, <h3>, <h4>, <table>, <thead>, <tbody>,
 *   <tr>, <th>, <td>, <strong>, <em>, <a>.
 * - Unwraps redundant nested / inner / empty <div> wrappers.
 * - Wraps topic content in strictly ONE parent <div> without any classes or styles: <div>...content...</div>.
 * - Optional Image Handling (stripImages):
 *   - When TRUE (default): strips all <img> tags, removes image captions, bracketed image codes ([Image: ...]),
 *     AI image prompt lines, and stock photo codes like #897489635 from the body text.
 *   - When FALSE: preserves standard <img> tags and image callout text.
 */

/**
 * Exact Tailwind Callout Box Designs (6 types)
 */
export const CALLOUT_DESIGNS = {
  'KEY PRINCIPLE': {
    title: 'KEY PRINCIPLE',
    variant: 'key-principle',
    cardClass:
      'border-blue-500 bg-blue-50 text-blue-900 dark:border-blue-400 dark:bg-blue-950/40 dark:text-blue-200',
    iconColorClass: 'text-blue-500 dark:text-blue-400',
    svgInner:
      '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"></path>',
  },
  'PAUSE TO CONSIDER': {
    title: 'PAUSE TO CONSIDER',
    variant: 'pause-to-consider',
    cardClass:
      'border-purple-500 bg-purple-50 text-purple-900 dark:border-purple-400 dark:bg-purple-950/40 dark:text-purple-200',
    iconColorClass: 'text-purple-500 dark:text-purple-400',
    svgInner:
      '<circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><path d="M12 17h.01"></path>',
  },
  'WHY IT MATTERS': {
    title: 'WHY IT MATTERS',
    variant: 'why-it-matters',
    cardClass:
      'border-emerald-500 bg-emerald-50 text-emerald-900 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-200',
    iconColorClass: 'text-emerald-500 dark:text-emerald-400',
    svgInner:
      '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"></path><path d="M9 18h6"></path><path d="M10 22h4"></path>',
  },
  'WATCH OUT FOR': {
    title: 'WATCH OUT FOR',
    variant: 'watch-out-for',
    cardClass:
      'border-amber-500 bg-amber-50 text-amber-900 dark:border-amber-400 dark:bg-amber-950/40 dark:text-amber-200',
    iconColorClass: 'text-amber-500 dark:text-amber-400',
    svgInner:
      '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path>',
  },
  'SAFETY NOTE': {
    title: 'SAFETY NOTE',
    variant: 'safety-note',
    cardClass:
      'border-slate-400 bg-slate-100 text-slate-800 dark:border-slate-400 dark:bg-slate-800/60 dark:text-slate-200',
    iconColorClass: 'text-slate-500 dark:text-slate-400',
    svgInner:
      '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path>',
  },
  HAZARD: {
    title: 'HAZARD',
    variant: 'hazard',
    cardClass:
      'border-rose-500 bg-rose-50 text-rose-900 dark:border-rose-400 dark:bg-rose-950/40 dark:text-rose-200',
    iconColorClass: 'text-rose-500 dark:text-rose-400',
    svgInner:
      '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"></path>',
  },
};

const CALLOUT_KEYS = Object.keys(CALLOUT_DESIGNS);

export function buildCalloutCardHtml(typeKey, bodyHtml) {
  const cfg = CALLOUT_DESIGNS[typeKey];
  if (!cfg) return bodyHtml;
  const trimmed = (bodyHtml || '').trim();
  const withBodyClass = trimmed.replace(
    /<p(?:\s+[^>]*)?>/gi,
    '<p class="leading-relaxed">'
  );
  const formattedBody = /^<(?:p|ul|ol)\b/i.test(withBodyClass)
    ? withBodyClass
    : `<p class="leading-relaxed">${withBodyClass}</p>`;

  return `<div data-variant="${cfg.variant}" data-callout="" class="my-3 flex items-center gap-3.5 rounded-lg border-l-4 py-4 pr-4 pl-4 ${cfg.cardClass}"><span data-callout-icon="" contenteditable="false" class="flex shrink-0 items-center justify-center select-none ${cfg.iconColorClass}"><svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-8" aria-hidden="true">${cfg.svgInner}</svg></span><div data-callout-body="" class="min-w-0 flex-1"><p class="leading-relaxed text-xs font-bold uppercase tracking-wider mb-1"><strong class="font-bold">${cfg.title}</strong></p>${formattedBody}</div></div>`;
}

/**
 * Detects and converts callout-style tables (e.g. | ★ | KEY PRINCIPLE ... |)
 * into the exact Tailwind callout card HTML without any <h3>.
 */
export function convertCalloutTablesToTailwind(rawHtml) {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  return rawHtml.replace(/<table[^>]*>[\s\S]*?<\/table>/gi, (tableHtml) => {
    const cells = tableHtml.match(/<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi);
    if (!cells || cells.length === 0 || cells.length > 4) return tableHtml;

    // Extract inner HTML of cells and find the one containing a callout heading
    const cellInners = cells.map((c) =>
      c
        .replace(/^<(?:td|th)[^>]*>/i, '')
        .replace(/<\/(?:td|th)>$/i, '')
        .trim()
    );

    // Usually 2 cells: [icon cell, content cell] or 1 cell: [content cell]
    let matchedKey = null;
    let bodyInner = '';

    for (let i = 0; i < cellInners.length; i++) {
      const plain = cellInners[i]
        .replace(/<[^>]+>/g, ' ')
        .replace(/(&nbsp;|&#160;|\u00a0)/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      for (const key of CALLOUT_KEYS) {
        const keyRegex = new RegExp(`^\\s*${key}\\b\\s*[:\\-–—]*\\s*`, 'i');
        if (keyRegex.test(plain)) {
          matchedKey = key;
          // Remove the heading label from the HTML cell
          let cleanedCell = cellInners[i]
            .replace(
              new RegExp(
                `<(?:h[1-6]|p|div|strong|b)[^>]*>\\s*(?:<[^>]+>\\s*)*${key}\\s*[:\\-–—]*\\s*(?:<\\/[^>]+>\\s*)*<\\/(?:h[1-6]|p|div|strong|b)>`,
                'i'
              ),
              ''
            )
            .replace(
              new RegExp(
                `(?:<\\/?(?:strong|b|span|p|div|h[1-6])[^>]*>\\s*)*${key}\\b\\s*[:\\-–—]*\\s*(?:<\\/(?:strong|b|span)[^>]*>\\s*)*`,
                'i'
              ),
              ''
            )
            .trim();

          // Strip any empty leading <p></p> or <br>
          cleanedCell = cleanedCell
            .replace(/^<p[^>]*>\s*<\/p>/i, '')
            .replace(/^(?:<br\s*\/?>\s*)+/i, '')
            .trim();

          // If there are subsequent cells with body text, append them
          const extraCells = cellInners
            .slice(i + 1)
            .filter((x) => x.replace(/<[^>]+>/g, '').trim().length > 0);
          if (extraCells.length > 0 && !cleanedCell) {
            cleanedCell = extraCells.join(' ');
          }

          // Ensure clean <p class="leading-relaxed"> tags inside body without random classes/styles/h3
          cleanedCell = cleanedCell
            .replace(
              /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi,
              '<p class="leading-relaxed">$1</p>'
            )
            .replace(/\s*(?:class|style)=(?:"[^"]*"|'[^']*')/gi, '')
            .replace(/<p(?:\s+[^>]*)?>/gi, '<p class="leading-relaxed">')
            .trim();

          if (cleanedCell && !/^<(?:p|ul|ol)\b/i.test(cleanedCell)) {
            cleanedCell = `<p class="leading-relaxed">${cleanedCell}</p>`;
          }
          bodyInner = cleanedCell;
          break;
        }
      }
      if (matchedKey) break;
    }

    if (!matchedKey || !bodyInner) return tableHtml;
    return buildCalloutCardHtml(matchedKey, bodyInner);
  });
}

/**
 * Masks existing Tailwind callout cards so HTML normalization/purging preserves them intact.
 */
function maskCalloutCards(html) {
  const blocks = [];
  const calloutStartRegex =
    /<div\b[^>]*\bdata-callout(?:=""|="[^"]*")?[^>]*>/gi;
  let result = '';
  let idx = 0;

  while (idx < html.length) {
    calloutStartRegex.lastIndex = idx;
    const startMatch = calloutStartRegex.exec(html);
    if (!startMatch) {
      result += html.slice(idx);
      break;
    }
    const startIdx = startMatch.index;
    result += html.slice(idx, startIdx);

    // Find matching closing </div> by counting nested div tags
    let depth = 0;
    let endIdx = -1;
    const tagRegex = /<\/?div\b[^>]*>/gi;
    tagRegex.lastIndex = startIdx;
    let match;
    while ((match = tagRegex.exec(html)) !== null) {
      if (match[0].startsWith('</')) {
        depth -= 1;
      } else {
        depth += 1;
      }
      if (depth === 0) {
        endIdx = match.index + match[0].length;
        break;
      }
    }

    if (endIdx === -1) {
      result += html.slice(startIdx);
      break;
    }

    const token = `__AUT_CALLOUT_BLOCK_${blocks.length}__`;
    blocks.push(html.slice(startIdx, endIdx));
    result += token;
    idx = endIdx;
  }

  return { maskedHtml: result, calloutBlocks: blocks };
}

/**
 * Extracts image asset codes (e.g. #897489635, FILE #: 43500089, Adobe Stock URLs) and AI prompt metadata from HTML or text
 * @param {string} rawHtml
 * @returns {object} { imageCodes, primaryImageCode, aiPrompts, primaryPrompt, hasImages }
 */
export function extractImageMetadata(rawHtml) {
  if (!rawHtml || typeof rawHtml !== 'string') {
    return {
      imageCodes: [],
      primaryImageCode: '',
      aiPrompts: [],
      primaryPrompt: '',
      hasImages: false,
    };
  }

  const hasImgTag = /<img[^>]*>/i.test(rawHtml);
  const imageCodes = [];

  // 1. Extract Adobe Stock URLs with numeric asset IDs (e.g. stock.adobe.com/images/.../43500089?prev_url=detail)
  const stockUrlMatches =
    rawHtml.match(/stock\.adobe\.com\/[^\s"'>]*\/(\d{6,12})/gi) || [];
  stockUrlMatches.forEach((u) => {
    const numMatch = u.match(/\d{6,12}/);
    if (numMatch) {
      const formatted = `#${numMatch[0]}`;
      if (!imageCodes.includes(formatted)) {
        imageCodes.push(formatted);
      }
    }
  });

  // 2. Extract FILE #: / File #: patterns (e.g. FILE #:  43500089, FILE #: 271990967)
  const fileMatches =
    rawHtml.match(
      /(?:FILE|File)\s*#?[:\s\u00a0&nbsp;]*(?:<[^>]+>)*[\s\u00a0&nbsp;]*(\d{6,12})/gi
    ) || [];
  fileMatches.forEach((f) => {
    const numMatch = f.match(/\d{6,12}/);
    if (numMatch) {
      const formatted = `#${numMatch[0]}`;
      if (!imageCodes.includes(formatted)) {
        imageCodes.push(formatted);
      }
    }
  });

  // 3. Extract 6-12 digit stock asset codes with # or ID: or Asset:, e.g. #897489635
  const codeMatches =
    rawHtml.match(/(?:#|ID:?\s*|Asset:?\s*|Stock\s*#?\s*)(\d{6,12})/gi) || [];
  codeMatches.forEach((m) => {
    const numMatch = m.match(/\d{6,12}/);
    if (numMatch) {
      const formatted = `#${numMatch[0]}`;
      if (!imageCodes.includes(formatted)) {
        imageCodes.push(formatted);
      }
    }
  });

  // Extract AI image prompts or visual descriptions
  const aiPrompts = [];
  const promptMatches = rawHtml.match(
    /(?:AI\s*Image\s*Prompt|Image\s*Prompt|Visual\s*Description|Visual\s*Prompt|Image\s*Suggestion)[:\s-]+([^<\n\r]+)/gi
  );
  if (promptMatches) {
    promptMatches.forEach((p) => {
      const cleaned = p
        .replace(
          /^(?:AI\s*Image\s*Prompt|Image\s*Prompt|Visual\s*Description|Visual\s*Prompt|Image\s*Suggestion)[:\s-]+/i,
          ''
        )
        .trim();
      if (cleaned && !aiPrompts.includes(cleaned)) {
        aiPrompts.push(cleaned);
      }
    });
  }

  const hasImages =
    hasImgTag ||
    imageCodes.length > 0 ||
    /stock\.adobe\.com/i.test(rawHtml) ||
    /FILE\s*#/i.test(rawHtml);

  return {
    imageCodes,
    primaryImageCode: imageCodes[0] || '',
    aiPrompts,
    primaryPrompt: aiPrompts[0] || '',
    hasImages,
  };
}

/**
 * Rigorously purges file codes (FILE #: <any number>), stock URLs, image asset lines, and slide markers
 * at the initial ingestion stage, ensuring they never pollute topic segmentation or final HTML.
 *
 * @param {string} rawHtml
 * @param {object} [options={}]
 * @returns {string} Cleaned HTML free of file numbers and slide markers
 */
export function purgeInitialStageArtifacts(rawHtml, options = {}) {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  const stripImages = options.stripImages !== false;
  // Replace &nbsp;, &#160;, and \u00a0 with standard space ' ' immediately
  let html = rawHtml.replace(/(&nbsp;|&#160;|\u00a0)/gi, ' ');

  // If stripImages is true (default), rigorously strip file codes, asset numbers, and images
  if (stripImages) {
    // 1. Strip entire paragraphs, headings, anchors, or divs containing FILE # with ANY number, stock.adobe.com, or asset codes
    html = html.replace(
      /<(p|h[1-6]|div|li)[^>]*>(?:(?!<\/\1>)[\s\S])*(?:file\s*#|stock\.adobe\.com|asset\s*id:?\s*\d+|image\s*asset\s*code)(?:(?!<\/\1>)[\s\S])*<\/\1>/gi,
      ''
    );

    // 2. Strip standalone anchors linking to stock.adobe.com or containing file codes
    html = html.replace(
      /<a\s+[^>]*href=["'][^"']*stock\.adobe\.com[^"']*["'][^>]*>[\s\S]*?<\/a>/gi,
      ''
    );

    // 3. Strip any inline FILE #: <any number> with ANY digit count, spacing, or punctuation (e.g. FILE #: 2315646879)
    html = html.replace(
      /(?:FILE|File|file)\s*#?[:\s\u00a0&nbsp;]*(?:<[^>]+>)*[\s\u00a0&nbsp;]*#?\d+[\s:.-]*/gi,
      ''
    );

    // 4. Strip standalone #<number> codes
    html = html.replace(/#\d+\b/g, '');

    // Strip base64 and <img> tags completely
    html = html.replace(/data:image\/[^;]+;base64,[a-zA-Z0-9+/=]+/gi, '');
    html = html.replace(/<img[^>]*>/gi, '');
  }

  // Standalone and leading Slide markers & Slide Titles are stripped
  // 5. Strip pure Slide markers and Slide Title tags (e.g. <p><strong>Slide 3</strong></p>, <p>Slide Title</p>, <h3>Slide 4</h3>, <div>Slide 5</div>)
  html = html.replace(
    /<(p|h[1-6]|div|li)[^>]*>(?:\s*<[^>]+>)*\s*(?:Slide\s*\d+|Slide\s*Title|Slide\s*Name)\s*[:.\-–—]*\s*(?:<\/[^>]+>\s*)*<\/\1>/gi,
    ''
  );

  // 6. Strip leading Slide markers and Slide Title prefixes from content paragraphs/headings (e.g. <p>Slide 1: Content...</p> -> <p>Content...</p>)
  html = html.replace(
    /(<(?:p|h[1-6]|li)[^>]*>(?:\s*<[^>]+>)*)\s*(?:Slide\s*\d+\s*[:.\-–—]*|Slide\s*Title\s*[:.\-–—]*)+\s*(?:<\/[^>]+>\s*)*(?=\S)/gi,
    '$1'
  );

  return html;
}

/**
 * Clean and normalize a block of raw HTML
 * @param {string} rawHtml - HTML snippet or full document HTML
 * @param {object} [options={}] - { stripImages: boolean }
 * @returns {string} - Clean inner semantic HTML without classes or styles
 */
export function normalizeHtmlContent(rawHtml, options = {}) {
  if (!rawHtml || typeof rawHtml !== 'string') return '';

  const stripImages = options.stripImages !== false; // default: true (clean text without image junk)
  const preserveTailwind = options.preserveTailwind === true;

  // Convert any callout tables (HAZARD, SAFETY NOTE, WHY IT MATTERS, PAUSE TO CONSIDER, WATCH OUT FOR, KEY PRINCIPLE)
  // into exact Tailwind callout cards and mask them BEFORE purgeInitialStageArtifacts so hex colors & icon <img>s stay 100% intact.
  let preHtml = rawHtml.replace(/(&nbsp;|&#160;|\u00a0)/gi, ' ');
  preHtml = convertCalloutTablesToTailwind(preHtml);
  const { maskedHtml: htmlWithMaskedCallouts, calloutBlocks } =
    maskCalloutCards(preHtml);
  let html = purgeInitialStageArtifacts(htmlWithMaskedCallouts, options);

  // 1. Remove comments, doctype / html / head / body tags, and svg presentation icons
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  html = html.replace(/<!DOCTYPE[^>]*>/gi, '');
  html = html.replace(/<\/?(html|head|body|meta|title|link)[^>]*>/gi, '');
  if (!preserveTailwind) {
    html = html.replace(/<svg[\s\S]*?<\/svg>/gi, '');
  }

  // 2. Remove XML tags and Word office namespaces (e.g., <o:p>, </o:p>, <w:...>)
  html = html.replace(/<\/?\w+:[^>]*>/gi, '');

  // Replace &nbsp;, &#160;, and unicode non-breaking spaces with standard space ' ' immediately
  html = html.replace(/(&nbsp;|&#160;|\u00a0)/gi, ' ');

  // 3. Remove non-semantic wrappers: <font>, <span> (preserve styled spans when preserving Tailwind)
  html = html.replace(/<\/?font[^>]*>/gi, '');
  if (!preserveTailwind) {
    // Spacer spans containing whitespace become a single space ' ' (e.g. Word mso-spacerun:yes or spacer spans)
    html = html.replace(/<span[^>]*>\s+<\/span>/gi, ' ');

    // Strip purely empty / decorative spans without any text or space (e.g. fake colored bullet dots or standalone bullet symbols)
    html = html.replace(
      /<span[^>]*>(?:&#8226;|&#x2022;|•|▪|–|-|\*)*<\/span>/gi,
      ''
    );
    // Recursively unwrap all text-containing spans
    let prevSpans;
    do {
      prevSpans = html;
      html = html.replace(/<span[^>]*>([\s\S]*?)<\/span>/gi, '$1');
    } while (html !== prevSpans);
  } else {
    html = html.replace(/<span>([\s\S]*?)<\/span>/gi, '$1');
  }

  // 4. Strip pure slide markers and Slide Titles (e.g. <p><strong>Slide 3 </strong></p>, <p>Slide Title</p>, <h3>Slide 6</h3>, <div>Slide 7</div>)
  // Standalone slide markers are PowerPoint/Word layout artifacts, not educational reading content
  html = html.replace(
    /<(?:p|h[1-6]|div)[^>]*>\s*(?:<[^>]+>\s*)*(?:Slide\s*\d+|Slide\s*Title|Slide\s*Name)\s*[:.\-–—]*\s*(?:<[^>]+>\s*)*<\/(?:p|h[1-6]|div)>/gi,
    ''
  );

  // Strip leading slide markers and Slide Title prefixes from content paragraphs/headings (e.g. <p><strong>Slide 1:</strong> Content here</p> -> <p>Content here</p>)
  html = html.replace(
    /(<(?:p|h[2-6]|li)[^>]*>(?:\s*<[^>]+>)*)\s*(?:Slide\s*\d+\s*[:.\-–—]*|Slide\s*Title\s*[:.\-–—]*)+\s*(?:<\/[^>]+>\s*)*(?=\S)/gi,
    '$1'
  );

  // If topicTitle is provided and stripImages is true, strip any leading paragraph or heading repeating the topic title
  if (options.topicTitle && stripImages) {
    const escapedTitle = options.topicTitle.replace(
      /[.*+?^${}()|[\]\\]/g,
      '\\$&'
    );
    const titleRegex = new RegExp(
      `^\\s*<(?:p|h[1-6]|div)[^>]*>(?:\\s*<[^>]+>)*\\s*${escapedTitle}\\s*(?:<\\/[^>]+>\\s*)*<\\/(?:p|h[1-6]|div)>`,
      'i'
    );
    html = html.replace(titleRegex, '');
  }

  // 5. Strip images, image links, FILE # codes, and prompts if stripImages is enabled
  if (stripImages) {
    // Strip <img> tags completely
    html = html.replace(/<img[^>]*>/gi, '');

    // Completely strip any base64 data URIs
    html = html.replace(/data:image\/[^;]+;base64,[a-zA-Z0-9+/=]+/gi, '');

    // Strip entire paragraphs or headings containing FILE #, stock.adobe.com URLs, or Asset IDs
    html = html.replace(
      /<p[^>]*>(?:(?!<\/p>)[\s\S])*(?:FILE\s*#|File\s*#|file\s*#|stock\.adobe\.com|Asset\s*ID:?\s*\d+)(?:(?!<\/p>)[\s\S])*<\/p>/gi,
      ''
    );
    html = html.replace(
      /<h[1-6][^>]*>(?:(?!<\/h[1-6]>)[\s\S])*(?:FILE\s*#|File\s*#|file\s*#|stock\.adobe\.com|Asset\s*ID:?\s*\d+)(?:(?!<\/h[1-6]>)[\s\S])*<\/h[1-6]>/gi,
      ''
    );

    // Strip paragraphs that represent image callouts, captions, bracketed descriptions, or prompts
    html = html.replace(
      /<p[^>]*>(?:(?!<\/p>)[\s\S])*(?:\[Image:?|\[Figure:?|Image:?|Figure\s*\d+:?|AI\s*Image\s*Prompt:?|Visual\s*Description:?|Visual\s*Prompt:?|Image\s*Prompt:?|Stock\s*Asset:?)(?:(?!<\/p>)[\s\S])*<\/p>/gi,
      ''
    );

    // Strip any remaining inline stock asset codes or FILE #: embedded in paragraphs
    html = html.replace(
      /(?:FILE|File|file)\s*#?[:\s\u00a0&nbsp;]*(?:<[^>]+>)*[\s\u00a0&nbsp;]*#?\d+[\s:.-]*/gi,
      ''
    );
    html = html.replace(/#\d+\b/g, '');
  } else {
    // Standardize <img> tags (strip inline styles/classes, preserve src and alt)
    html = html.replace(
      /<img\s+[^>]*src=(["'])(.*?)\1[^>]*>/gi,
      (m, q, src) => `<img src="${src}" alt="Topic Image" />`
    );
  }

  // 6. Strip ALL class and style attributes from all elements unless preserving Tailwind classes
  if (!preserveTailwind) {
    html = html.replace(/\s*class=(?:"[^"]*"|'[^']*')/gi, '');
    html = html.replace(/\s*style=(?:"[^"]*"|'[^']*')/gi, '');
  }

  // 7. Strip IDs, lang, and obsolete formatting/presentational attributes
  html = html.replace(
    /\s*(id|lang|align|valign|width|height|border|cellspacing|cellpadding|bgcolor|clear|color|face|size)=(?:"[^"]*"|'[^']*')/gi,
    ''
  );

  // 8. Standardize headers (strip any remaining attributes, enforce clean tags)
  if (!preserveTailwind) {
    // Mask <table>...</table> blocks so bold text inside <th> or <td> is NEVER turned into <h3>
    const tableBlocks = [];
    html = html.replace(/<table[^>]*>[\s\S]*?<\/table>/gi, (tbl) => {
      const token = `__AUT_TABLE_BLOCK_${tableBlocks.length}__`;
      tableBlocks.push(tbl);
      return token;
    });

    // Convert standalone bold paragraphs into <h3> headings ONLY outside tables,
    // ONLY when 2 to 5 words, not ending in punctuation (: . ? !), and preceding a paragraph/list/table.
    html = html.replace(
      /(<p[^>]*>\s*<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>\s*<\/p>)(\s*<(?:p|ul|ol|table)\b|(?:\s*__AUT_(?:TABLE|CALLOUT)_BLOCK_\d+__))?/gi,
      (match, fullP, text, nextBlock = '') => {
        const clean = text.trim();
        const plain = clean.replace(/<[^>]+>/g, '').trim();
        const words = plain.split(/\s+/).filter(Boolean);

        // If it ends with punctuation (:, ., ?, !), contains media/tables, or is not 2-5 words, keep as <p>
        if (
          /[:.?!]$/.test(plain) ||
          /<(?:img|table|ul|ol)\b/i.test(clean) ||
          words.length < 2 ||
          words.length > 5 ||
          clean.length > 100
        ) {
          return match;
        }
        // Only auto-convert if followed by a paragraph/list/table/callout block
        if (!nextBlock || !nextBlock.trim()) {
          return match;
        }
        return `<h3>${clean}</h3>${nextBlock}`;
      }
    );

    // Restore <table> blocks before table standardization
    tableBlocks.forEach((tbl, idx) => {
      html = html.replace(`__AUT_TABLE_BLOCK_${idx}__`, tbl);
    });

    html = html.replace(
      /<h2[^>]*>([\s\S]*?)<\/h2>/gi,
      (m, text) => `<h2>${text.trim()}</h2>`
    );
    html = html.replace(
      /<h3[^>]*>([\s\S]*?)<\/h3>/gi,
      (m, text) => `<h3>${text.trim()}</h3>`
    );
    html = html.replace(
      /<h[4-6][^>]*>([\s\S]*?)<\/h[4-6]>/gi,
      (m, text) => `<h4>${text.trim()}</h4>`
    );

    // 9. Standardize lists and list items
    html = html.replace(/<ul[^>]*>/gi, '<ul>');
    html = html.replace(/<ol[^>]*>/gi, '<ol>');
    html = html.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (m, text) => {
      const cleanText = text
        .trim()
        .replace(/^(\s*(?:&bull;|&#8226;|&#x2022;|•|▪|–|-|\*)\s*)+/gi, '');
      return `<li>${cleanText.trim()}</li>`;
    });

    // Merge consecutive / adjacent <ul> and <ol> lists into a single list
    let prevList;
    do {
      prevList = html;
      html = html.replace(/<\/ul>\s*<ul[^>]*>/gi, '');
      html = html.replace(/<\/ol>\s*<ol[^>]*>/gi, '');
    } while (html !== prevList);
  }

  // 10. Standardize paragraphs and drop completely empty paragraphs (or paragraphs containing only empty tags)
  if (!preserveTailwind) {
    html = html.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (m, content) => {
      const textOnly = content.replace(/<[^>]*>/g, '').trim();
      const hasMedia = /<img[^>]*>/i.test(content);
      const trimmed = content.trim();
      if (
        (!textOnly && !hasMedia) ||
        trimmed === '&nbsp;' ||
        trimmed === '<br>' ||
        trimmed === '<br/>'
      ) {
        return '';
      }
      return `<p>${trimmed}</p>`;
    });
  } else {
    html = html.replace(
      /<p(\s+[^>]*)?>([\s\S]*?)<\/p>/gi,
      (m, attrs, content) => {
        const textOnly = content.replace(/<[^>]*>/g, '').trim();
        const hasMedia = /<img[^>]*>/i.test(content);
        const trimmed = content.trim();
        if (
          (!textOnly && !hasMedia) ||
          trimmed === '&nbsp;' ||
          trimmed === '<br>' ||
          trimmed === '<br/>'
        ) {
          return '';
        }
        return `<p${attrs || ''}>${trimmed}</p>`;
      }
    );
  }

  // 10. Standardize strong and emphasis while strictly preserving spaces outside tags
  html = html.replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, '<strong>$1</strong>');
  html = html.replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, '<em>$1</em>');
  html = html.replace(
    /<(strong|em)[^>]*>([\s\S]*?)<\/\1>/gi,
    (m, tag, inner) => {
      const hasLeading = /^\s/.test(inner);
      const hasTrailing = /\s$/.test(inner);
      const trimmed = inner.trim();
      if (!trimmed) return hasLeading || hasTrailing ? ' ' : '';
      return `${hasLeading ? ' ' : ''}<${tag}>${trimmed}</${tag}>${hasTrailing ? ' ' : ''}`;
    }
  );

  // Guarantee a single space after colon when immediately adjacent to an HTML tag, link, or text (e.g. Grounding:<a ...> -> Grounding: <a ...>, Grounding:29 CFR -> Grounding: 29 CFR)
  html = html.replace(
    /(:(?:\s*<\/(?:strong|em|b|i|span)>)+)(?=[^\s\/>,;.])/gi,
    '$1 '
  );
  html = html.replace(/:(?=<[a-zA-Z])/gi, ': ');
  html = html.replace(
    /([a-zA-Z]+):\s*(?=[a-zA-Z0-9])/g,
    (m, word, offset, fullStr) => {
      if (/^https?$/i.test(word)) return m;
      const before = fullStr.substring(Math.max(0, offset - 30), offset);
      if (/=["'][^"']*$/.test(before)) return m;
      return `${word}: `;
    }
  );

  // 11. Standardize tables: unwrap thead/tbody/tfoot, prune empty tr rows, and apply standard classes
  html = html.replace(/<\/?(?:thead|tbody|tfoot)[^>]*>/gi, '');
  html = html.replace(/<th[^>]*>([\s\S]*?)<\/th>/gi, (m, text) => {
    // Never allow <h3> inside <th>; convert to <p class="mb-0">,
    // and ensure any <p> inside <th> has class="mb-0".
    const cleanTh = text
      .trim()
      .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '<p class="mb-0">$1</p>')
      .replace(/<p(?:\s+[^>]*)?>/gi, '<p class="mb-0">');
    return `<th>${cleanTh}</th>`;
  });
  html = html.replace(
    /<td[^>]*>([\s\S]*?)<\/td>/gi,
    (m, text) => `<td>${text.trim()}</td>`
  );

  // Prune any tr where all child cells (th/td) are empty
  html = html.replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (m, inner) => {
    const cells = inner.match(/<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi);
    if (!cells || cells.length === 0) return '';
    const hasContent = cells.some((cell) => {
      const text = cell
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&#160;/gi, ' ')
        .trim();
      const hasMedia = /<img[^>]*>/i.test(cell);
      return text.length > 0 || hasMedia;
    });
    return hasContent ? `<tr>${inner.trim()}</tr>` : '';
  });

  // Assign standard LMS table classes
  html = html.replace(
    /<table[^>]*>/gi,
    '<table class="table table-m table-bordered table-yellow">'
  );

  // Remove any table that has no tr left
  html = html.replace(/<table[^>]*>\s*<\/table>/gi, '');

  // 12. Unwrap inner / nested / empty <div> tags (unless preserving Tailwind container hierarchy)
  let prev;
  do {
    prev = html;
    html = html.replace(/<div>\s*<\/div>/gi, '');
    if (!preserveTailwind) {
      html = html.replace(/<div>([\s\S]*?)<\/div>/gi, '$1');
    }
  } while (html !== prev);

  // Merge consecutive / adjacent <ul> and <ol> lists into a single list
  let prevListAfterDivs;
  do {
    prevListAfterDivs = html;
    html = html.replace(/<\/ul>\s*<ul[^>]*>/gi, '');
    html = html.replace(/<\/ol>\s*<ol[^>]*>/gi, '');
  } while (html !== prevListAfterDivs);

  // 13. Paragraph preceding bullet points ending in ':' gets class="mb-0", and <ol> gets class="mt-0"
  html = html.replace(
    /<p([^>]*)>((?:(?!<\/?p\b)[\s\S])*?)<\/p>(\s*<(ul|ol)[^>]*>)/gi,
    (match, attrs, content, listWhitespaceAndTag, listTagName) => {
      const textOnly = content
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&#160;/gi, ' ')
        .trim();
      if (textOnly.endsWith(':')) {
        const isOl = listTagName.toLowerCase() === 'ol';
        const formattedListTag = isOl
          ? listWhitespaceAndTag.replace(/<ol[^>]*>/i, '<ol class="mt-0">')
          : listWhitespaceAndTag;
        return `<p class="mb-0">${content.trim()}</p>${formattedListTag}`;
      }
      return match;
    }
  );

  // 14. Clean links (preserve href and target)
  html = html.replace(
    /<a\s+[^>]*href=(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$3</a>'
  );

  // 15. In-content images formatting: <p class="text-center"><img src="..." class="w-75" alt="Topic Image" /></p>
  if (!stripImages && !preserveTailwind) {
    html = html.replace(
      /<img\s+[^>]*src=(["'])(.*?)\1[^>]*>/gi,
      (m, q, src) => `<img src="${src}" class="w-75" alt="Topic Image" />`
    );
    html = html.replace(
      /<p[^>]*>\s*(<img\s+[^>]*class=["']w-75["'][^>]*>)\s*<\/p>/gi,
      '<p class="text-center">$1</p>'
    );
    html = html.replace(
      /(?<!<p[^>]*>\s*)(<img\s+[^>]*class=["']w-75["'][^>]*>)(?!\s*<\/p>)/gi,
      '<p class="text-center">$1</p>'
    );
  }

  // 16. Clean up multiple empty lines or trailing breaks
  html = html.replace(/<p>\s*<\/p>/gi, '');
  html = html.replace(/(\r?\n\s*){3,}/g, '\n\n');

  // Restore masked Tailwind callout cards intact
  calloutBlocks.forEach((block, idx) => {
    html = html.replace(`__AUT_CALLOUT_BLOCK_${idx}__`, block);
  });

  // 17. Guarantee zero leftover &nbsp;, &#160;, or \u00a0 entities and collapse horizontal runs of spaces
  html = html.replace(/(&nbsp;|&#160;|\u00a0)/gi, ' ');
  html = html.replace(/[^\S\r\n]{2,}/g, ' ');

  return html.trim();
}

/**
 * Wraps clean inner HTML in LMS container
 * @param {string} innerHtml - Normalized inner HTML
 * @param {object} [options={}] - { stripImages: boolean, preserveTailwind: boolean }
 * @returns {string} - Clean LMS editorHtml
 */
export function wrapInLmsContainer(innerHtml, options = {}) {
  let clean = normalizeHtmlContent(innerHtml, options);
  if (!clean || clean.trim() === '') return '';
  if (options.demoteH2ToH3) {
    clean = clean
      .replace(/<h2(\s+[^>]*)?>/gi, '<h3$1>')
      .replace(/<\/h2>/gi, '</h3>');
  }
  if (
    options.preserveTailwind &&
    clean.startsWith('<div') &&
    clean.endsWith('</div>')
  ) {
    return clean;
  }
  return `<div>${clean}</div>`;
}

/**
 * Calculates word count from an HTML string or text
 * Smartly purges script tags, style rules, comments, SVG definitions,
 * and HTML tags before splitting into actual visible words.
 *
 * @param {string} htmlOrText
 * @returns {number}
 */
export function calculateWordCount(htmlOrText) {
  if (!htmlOrText || typeof htmlOrText !== 'string') return 0;
  // 1. Strip non-content blocks (scripts, styles, comments, svgs)
  let plain = htmlOrText
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');
  // 2. Strip all HTML tags
  plain = plain.replace(/<[^>]+>/g, ' ');
  // 3. Decode common entities
  plain = plain
    .replace(/(&nbsp;|&#160;|\u00a0)/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  // 4. Collapse whitespace
  plain = plain.replace(/\s+/g, ' ').trim();
  if (!plain) return 0;
  return plain.split(/\s+/).filter(Boolean).length;
}

/**
 * Calculates reading duration in seconds for a topic
 * Reference formula: Math.max(30, Math.round(wordCount * 0.5))
 * @param {number|string} wordCountOrHtml
 * @returns {number} duration in seconds
 */
export function calculateTopicDuration(wordCountOrHtml) {
  const wordCount =
    typeof wordCountOrHtml === 'number'
      ? wordCountOrHtml
      : calculateWordCount(wordCountOrHtml);
  return Math.max(30, Math.round(wordCount * 0.5));
}

/**
 * Purges all random classes and inline styles from an HTML string,
 * strictly keeping only LMS standard classes:
 * - <p class="mb-0"> for paragraphs ending in a colon preceding lists
 * - <ol class="mt-0"> for ordered lists following colon paragraphs
 * - <table class="table table-m table-bordered table-yellow"> for tables
 *
 * Strips fake bullet spans, unwrap inner spans/divs, and wraps in strictly 1 <div>.
 *
 * @param {string} rawHtml
 * @param {object} [options={}]
 * @returns {string} Fully cleaned LMS HTML
 */
export function purgeRandomClassesAndStyles(rawHtml, options = {}) {
  return wrapInLmsContainer(rawHtml, {
    ...options,
    preserveTailwind: false,
  });
}

/**
 * Scans a Course JSON for:
 * 1. Callout tables (HAZARD, SAFETY NOTE, WHY IT MATTERS, PAUSE TO CONSIDER, WATCH OUT FOR, KEY PRINCIPLE)
 * 2. <h3> tags mistakenly placed inside <th> table cells
 * 3. Borderline/ambiguous standalone bold <p><strong>...</strong></p> outside tables (e.g. 1 word or 6-12 words)
 *    that were NOT auto-converted to <h3>, so the user can review and Apply 1-by-1 or Apply All.
 */
export function detectCalloutAndHeadingCandidates(courseJson) {
  if (!courseJson || !Array.isArray(courseJson.modules)) return [];
  const candidates = [];

  courseJson.modules.forEach((mod, mIdx) => {
    (mod.lessons || []).forEach((lesson, lIdx) => {
      (lesson.topics || []).forEach((topic, tIdx) => {
        const html = topic?.leftDiv?.editorHtml || '';
        if (!html) return;

        // 1. Detect unconverted callout tables
        const tables = html.match(/<table[^>]*>[\s\S]*?<\/table>/gi) || [];
        tables.forEach((tbl, tblIdx) => {
          const converted = convertCalloutTablesToTailwind(tbl);
          if (converted !== tbl) {
            candidates.push({
              id: `callout_${mIdx}_${lIdx}_${tIdx}_${tblIdx}`,
              type: 'callout-table',
              label: 'Callout Table → Tailwind Card',
              moduleName: mod.name || `Module ${mIdx}`,
              lessonName: lesson.name || `Lesson ${lIdx}`,
              topicId: topic.id,
              topicName: topic.name || 'Untitled Slide',
              originalSnippet: tbl,
              proposedSnippet: converted,
              previewText: tbl
                .replace(/<[^>]+>/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 140),
            });
          } else if (/<th[^>]*>[\s\S]*?<h[1-6][^>]*>/i.test(tbl)) {
            const fixedTbl = tbl.replace(
              /<th([^>]*)>([\s\S]*?)<\/th>/gi,
              (m, attrs, inner) =>
                `<th${attrs}>${inner.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '<p>$1</p>')}</th>`
            );
            candidates.push({
              id: `thfix_${mIdx}_${lIdx}_${tIdx}_${tblIdx}`,
              type: 'table-th-fix',
              label: 'Table <th><h3> → <th><p>',
              moduleName: mod.name || `Module ${mIdx}`,
              lessonName: lesson.name || `Lesson ${lIdx}`,
              topicId: topic.id,
              topicName: topic.name || 'Untitled Slide',
              originalSnippet: tbl,
              proposedSnippet: fixedTbl,
              previewText: 'Convert <h3> inside table <th> to <p>',
            });
          }
        });

        // 2. Detect borderline standalone bold <p><strong>...</strong></p> outside tables
        let strippedTables = html.replace(
          /<table[^>]*>[\s\S]*?<\/table>/gi,
          ''
        );
        const boldMatches = [
          ...strippedTables.matchAll(
            /<p[^>]*>\s*<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>\s*<\/p>/gi
          ),
        ];
        boldMatches.forEach((m, bIdx) => {
          const fullP = m[0];
          const inner = (m[1] || '').trim();
          const plain = inner.replace(/<[^>]+>/g, '').trim();
          const words = plain.split(/\s+/).filter(Boolean);
          if (
            !plain ||
            plain.endsWith(':') ||
            /<(?:img|table|ul|ol)\b/i.test(inner) ||
            words.length === 0 ||
            words.length > 12 ||
            plain.length > 120
          ) {
            return;
          }
          candidates.push({
            id: `bold_${mIdx}_${lIdx}_${tIdx}_${bIdx}`,
            type: 'bold-heading',
            label: `Bold Line (${words.length} words) → <h3>`,
            moduleName: mod.name || `Module ${mIdx}`,
            lessonName: lesson.name || `Lesson ${lIdx}`,
            topicId: topic.id,
            topicName: topic.name || 'Untitled Slide',
            originalSnippet: fullP,
            proposedSnippet: `<h3>${inner}</h3>`,
            previewText: plain,
          });
        });
      });
    });
  });

  return candidates;
}

/**
 * Applies a single callout or heading candidate to a Course JSON (returns new Course JSON)
 */
export function applyCandidateToCourseJson(courseJson, candidate) {
  if (!courseJson || !candidate) return courseJson;
  const cloned = JSON.parse(JSON.stringify(courseJson));
  for (const mod of cloned.modules || []) {
    for (const lesson of mod.lessons || []) {
      for (const topic of lesson.topics || []) {
        if (topic.id !== candidate.topicId) continue;
        const html = topic?.leftDiv?.editorHtml || '';
        if (html.includes(candidate.originalSnippet)) {
          topic.leftDiv.editorHtml = html.replace(
            candidate.originalSnippet,
            candidate.proposedSnippet
          );
          return cloned;
        }
      }
    }
  }
  return cloned;
}

/**
 * Applies all detected callout & heading candidates to a Course JSON
 */
export function applyAllCandidatesToCourseJson(courseJson, candidates) {
  let updated = JSON.parse(JSON.stringify(courseJson));
  for (const cand of candidates || []) {
    updated = applyCandidateToCourseJson(updated, cand);
  }
  return updated;
}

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
  HAZARD: {
    title: 'HAZARD',
    borderBg: 'border-[#e53e3e] bg-[#ffe5e5]',
    iconBg: 'bg-[#e53e3e]',
    iconUrl:
      'https://media.hazwoper-osha.com/wp-content/uploads/2026/06/1780574283/Fire.webp',
    iconAlt: 'Fire Icon',
    iconClass: 'h-[30px] w-[30px] object-contain brightness-0 invert',
    titleColor: 'text-[#c53030]',
  },
  'SAFETY NOTE': {
    title: 'SAFETY NOTE',
    borderBg: 'border-[#0d5ea6] bg-[#dbe5ef]',
    iconBg: 'bg-[#0d5ea6]',
    iconUrl:
      'https://media.hazwoper-osha.com/wp-content/uploads/2026/06/1780574282/Shield.webp',
    iconAlt: 'Shield Icon',
    iconClass: 'h-[30px] w-[30px] object-contain brightness-0 invert',
    titleColor: 'text-[#123b66]',
  },
  'WHY IT MATTERS': {
    title: 'WHY IT MATTERS',
    borderBg: 'border-[#276749] bg-[#e6f9ec]',
    iconBg: 'bg-[#276749]',
    iconUrl:
      'https://media.hazwoper-osha.com/wp-content/uploads/2026/06/1780906289/Bulb.webp',
    iconAlt: 'Bulb Icon',
    iconClass: 'h-[45px] w-[55px] object-contain brightness-0 invert',
    titleColor: 'text-[#276749]',
  },
  'PAUSE TO CONSIDER': {
    title: 'PAUSE TO CONSIDER',
    borderBg: 'border-[#0d5ea6] bg-[#dbe5ef]',
    iconBg: 'bg-[#0d5ea6]',
    iconUrl:
      'https://media.hazwoper-osha.com/wp-content/uploads/2026/06/1781259680/Question-Mark.webp',
    iconAlt: 'Question Mark Icon',
    iconClass: 'h-[30px] w-[30px] object-contain brightness-0 invert',
    titleColor: 'text-[#123b66]',
  },
  'WATCH OUT FOR': {
    title: 'WATCH OUT FOR',
    borderBg: 'border-[#d35400] bg-[#ffefdb]',
    iconBg: 'bg-[#d35400]',
    iconUrl:
      'https://media.hazwoper-osha.com/wp-content/uploads/2026/06/1780575104/Warning-Sign.webp',
    iconAlt: 'Warning Sign Icon',
    iconClass: 'h-[30px] w-[30px] object-contain brightness-0 invert',
    titleColor: 'text-[#ca4603]',
  },
  'KEY PRINCIPLE': {
    title: 'KEY PRINCIPLE',
    borderBg: 'border-[#ffc900] bg-[#fffdd8]',
    iconBg: 'bg-[#ffc900]',
    iconUrl:
      'https://media.hazwoper-osha.com/wp-content/uploads/2026/06/1780575681/Star.webp',
    iconAlt: 'Star Icon',
    iconClass: 'h-[30px] w-[30px] object-contain brightness-0 invert',
    titleColor: 'text-[#b7791f]',
  },
};

const CALLOUT_KEYS = Object.keys(CALLOUT_DESIGNS);

export function buildCalloutCardHtml(typeKey, bodyHtml) {
  const cfg = CALLOUT_DESIGNS[typeKey];
  if (!cfg) return bodyHtml;
  const trimmed = (bodyHtml || '').trim();
  const formattedBody = /^<(?:p|ul|ol)\b/i.test(trimmed)
    ? trimmed
    : `<p>${trimmed}</p>`;

  return `<div class="my-5 flex items-stretch overflow-hidden rounded-[5px] border ${cfg.borderBg} font-[Arial,sans-serif]"><div class="flex w-[60px] min-w-[60px] items-center justify-center ${cfg.iconBg} p-3"><img src="${cfg.iconUrl}" alt="${cfg.iconAlt}" class="${cfg.iconClass}"></div><div class="flex-1 p-3 px-4"><div class="m-0 text-[18px] font-bold uppercase tracking-[3px] ${cfg.titleColor}">${cfg.title}</div><div class="m-0 text-[16px] leading-[1.5] text-[#444]">${formattedBody}</div></div></div>`;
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

          // Ensure clean <p> tags inside body without random classes/styles/h3
          cleanedCell = cleanedCell
            .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '<p>$1</p>')
            .replace(/\s*(?:class|style)=(?:"[^"]*"|'[^']*')/gi, '')
            .trim();

          if (cleanedCell && !/^<(?:p|ul|ol)\b/i.test(cleanedCell)) {
            cleanedCell = `<p>${cleanedCell}</p>`;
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
  const markerPrefix =
    'my-5 flex items-stretch overflow-hidden rounded-[5px] border';
  let result = '';
  let idx = 0;

  while (idx < html.length) {
    const startIdx = html.indexOf(`<div class="${markerPrefix}`, idx);
    if (startIdx === -1) {
      result += html.slice(idx);
      break;
    }
    result += html.slice(idx, startIdx);

    // Find matching closing </div> by counting nested div tags
    let depth = 0;
    let pos = startIdx;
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
      pos = tagRegex.lastIndex;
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
  if (!stripImages) {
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

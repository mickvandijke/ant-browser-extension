/**
 * The notice the extension adds to a website page it shows as a static page,
 * when the page has scripts: they are not running, and the page does not say
 * so itself. It tells the reader, and how to run them: with a link to the
 * page in the sandbox (see `site-domain.ts`) when the sandbox is in use, and
 * otherwise with the settings that put it in use.
 *
 * The notice is plain HTML inside a declarative shadow root, so the page's
 * stylesheet does not reach it and it needs no script. It is written in ASCII
 * alone, so it reads the same in whatever encoding the page is in.
 */

/** Marks the notice's element, for page styles and automated checks. */
export const SCRIPTS_NOTICE_ATTRIBUTE = "data-ant-scripts-notice";

/**
 * The id of the "Website scripts" group in the settings page. The notice links
 * to it as the page's fragment, which opens the group and does nothing else.
 */
export const SITE_SCRIPTS_SETTINGS_ID = "website-scripts";

/** Where the notice's links go. */
export interface ScriptsNoticeState {
  /** The full URL of the settings page: a path would resolve inside the site. */
  readonly settingsUrl: string;
  /** The page's URL in the sandbox; none while website scripts are switched off. */
  readonly sandboxUrl?: string;
}

const COMMENT = /<!--[\s\S]*?-->/gu;
const SCRIPT_TAG = /<script\b([^>]*)>/giu;
const TYPE_ATTRIBUTE = /\stype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/iu;
/** `type` values a browser runs; any other, such as `application/ld+json`, is data. */
const EXECUTABLE_TYPES = new Set([
  "",
  "module",
  "text/javascript",
  "application/javascript",
  "text/ecmascript",
  "application/ecmascript",
  "application/x-javascript",
  "text/jscript",
  "text/livescript",
]);

/** Whether a page has a script element a browser would run. Data blocks and commented-out scripts do not count. */
export function pageHasScripts(html: string): boolean {
  for (const match of html.replace(COMMENT, "").matchAll(SCRIPT_TAG)) {
    const type = TYPE_ATTRIBUTE.exec(match[1] ?? "");
    const value = (type?.[1] ?? type?.[2] ?? type?.[3] ?? "").split(";", 1)[0]!.trim().toLowerCase();
    if (EXECUTABLE_TYPES.has(value)) return true;
  }
  return false;
}

const BODY_TAG = /<body\b[^>]*>/iu;
const HEAD_END = /<\/head\s*>/iu;

/**
 * Put the notice at the top of a page: after its `<body>` tag, or after its
 * head when it writes no body tag, or else at its end. Never before the
 * doctype, which would change how the browser lays the page out.
 */
export function addScriptsNotice(html: string, state: ScriptsNoticeState): string {
  const notice = scriptsNotice(state);
  const anchor = BODY_TAG.exec(html) ?? HEAD_END.exec(html);
  if (!anchor) return html + notice;
  const at = anchor.index + anchor[0].length;
  return html.slice(0, at) + notice + html.slice(at);
}

function scriptsNotice(state: ScriptsNoticeState): string {
  const body = state.sandboxUrl === undefined ? switchOnSteps(state.settingsUrl) : sandboxOffer(state.sandboxUrl, state.settingsUrl);
  return (
    `<div ${SCRIPTS_NOTICE_ATTRIBUTE}><template shadowrootmode="open"><style>${NOTICE_STYLE}</style>` +
    `<div class="bar" role="note">${body}` +
    '<label class="close" title="Hide this message"><input type="checkbox" aria-label="Hide this message">' +
    '<span aria-hidden="true">&times;</span></label>' +
    "</div></template></div>"
  );
}

const FROM_EXTENSION = '<p class="from">This message is from the Autonomi extension, not from the site.</p>';

/** Scripts can run: one link opens this page in the sandbox, where they do. */
function sandboxOffer(sandboxUrl: string, settingsUrl: string): string {
  return (
    "<details>" +
    '<summary><span class="icon" aria-hidden="true">i</span>' +
    '<span class="what"><b>This is the plain version of this site.</b> Open it in the script sandbox to use its interactive parts. ' +
    '<span class="more">What is this?</span></span></summary>' +
    '<div class="steps"><p>Scripts are the code behind a site\'s buttons, menus and apps. ' +
    "Here, Autonomi leaves them out. The script sandbox opens the site at an address of its own, " +
    "where its scripts can run without reaching your other sites or the extension.</p>" +
    `<p>To skip this step next time, <a href="${escapeAttribute(settingsUrl)}" target="_blank" rel="noopener">open the Autonomi settings</a> ` +
    "and switch on <b>Open sandbox automatically</b>.</p>" +
    `${FROM_EXTENSION}</div>` +
    "</details>" +
    // Built by the extension from the validated site domain, the site's address and this page's path.
    `<a class="go" href="${escapeAttribute(sandboxUrl)}" rel="noopener noreferrer">Open in sandbox</a>`
  );
}

/** Website scripts are switched off: the steps that switch them on. */
function switchOnSteps(settingsUrl: string): string {
  return (
    "<details>" +
    '<summary><span class="icon" aria-hidden="true">i</span>' +
    '<span class="what"><b>Parts of this site are switched off.</b> It uses scripts, and Autonomi has been set not to run them.</span>' +
    '<span class="how">Show me how</span></summary>' +
    '<div class="steps"><p>Scripts are the code behind a site\'s buttons, menus and apps. ' +
    "While they are switched off, Autonomi shows every site as a plain page. To switch them on:</p>" +
    `<ol><li><a href="${escapeAttribute(settingsUrl)}" target="_blank" rel="noopener">Open the Autonomi settings</a>.</li>` +
    "<li>Under <b>Website scripts</b>, switch on <b>Run website scripts</b>.</li>" +
    "<li>Come back to this tab and reload the page.</li></ol>" +
    `${FROM_EXTENSION}</div>` +
    "</details>"
  );
}

function escapeAttribute(value: string): string {
  return value.replace(/&/gu, "&amp;").replace(/"/gu, "&quot;").replace(/</gu, "&lt;");
}

/**
 * Self-contained: `all: initial` keeps the page's own styles for text and
 * boxes out. The close box is a checkbox, so hiding the notice needs no script.
 */
const NOTICE_STYLE =
  ":host{all:initial;display:block}" +
  ".bar{display:flex;align-items:flex-start;background:#e6f4fd;color:#232a59;border-bottom:1px solid rgba(35,42,89,.18);" +
  "font:14px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif}" +
  ".bar:has(.close input:checked){display:none}" +
  "details{flex:1;min-width:0}" +
  "summary{display:flex;align-items:center;gap:10px;padding:9px 4px 9px 16px;cursor:pointer;list-style:none}" +
  "summary::-webkit-details-marker{display:none}" +
  ".icon{flex:none;width:18px;height:18px;border-radius:50%;background:#232a59;color:#fff;" +
  "font:700 12px/18px Georgia,serif;text-align:center}" +
  ".what{flex:1;min-width:0}" +
  ".how,.go{flex:none;padding:3px 12px;border-radius:6px;background:#232a59;color:#fff;font-weight:600;white-space:nowrap}" +
  "summary:hover .how,.go:hover{background:#3a4380}" +
  ".go{margin:7px 0 7px 8px;text-decoration:none}" +
  ".go:focus-visible{outline:2px solid #232a59;outline-offset:2px}" +
  ".more{font-weight:600;text-decoration:underline;text-underline-offset:2px;white-space:nowrap}" +
  "details[open] .more{display:none}" +
  "summary:focus-visible{outline:2px solid #232a59;outline-offset:-2px}" +
  "details[open] .how{background:transparent;color:#232a59;box-shadow:inset 0 0 0 1px rgba(35,42,89,.45)}" +
  ".steps{padding:0 16px 14px 44px;max-width:44em}" +
  ".steps p{margin:0 0 8px}" +
  ".steps ol{margin:0;padding-left:1.3em}.steps li{margin:4px 0}" +
  ".from{margin:10px 0 0!important;color:rgba(35,42,89,.7);font-size:13px}" +
  "a{color:#232a59;font-weight:600;text-decoration:underline;text-underline-offset:2px}" +
  "a:hover{text-decoration-thickness:2px}" +
  ".close{flex:none;display:flex;align-items:center;justify-content:center;width:36px;height:39px;" +
  "font-size:20px;line-height:1;color:rgba(35,42,89,.7);cursor:pointer}" +
  ".close:hover{color:#232a59}" +
  ".close input{position:absolute;opacity:0;width:1px;height:1px;margin:0}" +
  ".close:has(input:focus-visible){outline:2px solid #232a59;outline-offset:-4px;border-radius:8px}" +
  "b{font-weight:700}" +
  "@media (max-width:560px){.bar{flex-wrap:wrap}details{flex:1 1 calc(100% - 36px)}.go{order:3;margin:0 0 12px 44px}}";

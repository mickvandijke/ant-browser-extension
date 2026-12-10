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
 *
 * It is a strip above the site, not part of it: fixed to the top of the
 * window at the full width, in front of anything the page draws there, with
 * the page moved down by the strip's height so the strip covers none of it.
 * It leaves with the top of the page as the page scrolls.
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

/** The strip's height, and its height on a narrow window when it has a button to put on a second row. */
const STRIP_HEIGHT_PX = 40;
const STRIP_TWO_ROW_HEIGHT_PX = 76;
const NARROW_WINDOW_PX = 560;

function scriptsNotice(state: ScriptsNoticeState): string {
  const offer = state.sandboxUrl !== undefined;
  const body = offer ? sandboxOffer(state.sandboxUrl, state.settingsUrl) : switchOnSteps(state.settingsUrl);
  const narrowHeight = offer ? STRIP_TWO_ROW_HEIGHT_PX : STRIP_HEIGHT_PX;
  return (
    `<div ${SCRIPTS_NOTICE_ATTRIBUTE}><template shadowrootmode="open"><style>${noticeStyle(narrowHeight)}</style>` +
    `<div class="bar" role="note">${body}<slot name="close"></slot></div></template>` +
    `<style>${pageStyle(narrowHeight)}</style>` +
    // The close box is the page's own element, so the page's layout can follow it: see `pageStyle`.
    '<input slot="close" type="checkbox" aria-label="Hide this message" title="Hide this message">' +
    "</div>"
  );
}

const CLOSED = `[${SCRIPTS_NOTICE_ATTRIBUTE}]>input:checked`;

/**
 * Makes room for the strip above the page, until the strip is closed, which
 * also takes the strip away. The room is padding inside the root's own
 * height, so a page that fills the window still fits in it.
 */
function pageStyle(narrowHeight: number): string {
  const open = `html:not(:has(${CLOSED}))`;
  return (
    `[${SCRIPTS_NOTICE_ATTRIBUTE}]:has(>input:checked){display:none!important}` +
    `${open}{box-sizing:border-box!important;padding-top:${STRIP_HEIGHT_PX}px!important}` +
    (narrowHeight === STRIP_HEIGHT_PX ? "" : `@media (max-width:${NARROW_WINDOW_PX}px){${open}{padding-top:${narrowHeight}px!important}}`)
  );
}

const FROM_EXTENSION = '<p class="from">This message is from the Autonomi extension, not from the site.</p>';

/** Scripts can run: one link opens this page in the sandbox, where they do. */
function sandboxOffer(sandboxUrl: string, settingsUrl: string): string {
  return (
    "<details>" +
    '<summary><span class="icon" aria-hidden="true">i</span>' +
    '<span class="what"><b>This is the plain version of this site.</b> Open it in the script sandbox to use its interactive parts.</span>' +
    '<span class="more">What is this?</span></summary>' +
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

const INK = "#232a59";
const PAPER = "#e6f4fd";
const RULE = "rgba(35,42,89,.18)";
/** The close box's cross: two diagonal strokes, drawn as gradients so the notice loads nothing, not even a data URL. */
const STROKE = `transparent 44%,${INK} 44% 56%,transparent 56%`;
const CROSS = `linear-gradient(45deg,${STROKE}),linear-gradient(-45deg,${STROKE})`;

/**
 * Self-contained, and marked important throughout the parts a page could
 * reach: a shadow root's important rules for its host and its slotted
 * children win over the page's own, so the page's stylesheet moves and
 * restyles nothing. The close box is a checkbox, so hiding the strip needs no
 * script. The bar moves up with the first of the page's scrolling, as if it
 * were the top of the page.
 */
function noticeStyle(narrowHeight: number): string {
  const twoRows = narrowHeight !== STRIP_HEIGHT_PX;
  return (
    // Everything that places or shows the host, except `display`, which the page's own rule for the close box sets.
    ":host{all:initial;display:block;position:fixed!important;inset:0 0 auto 0!important;width:auto!important;" +
    `height:${STRIP_HEIGHT_PX}px!important;min-height:0!important;max-height:none!important;margin:0!important;padding:0!important;` +
    "border:0!important;background:none!important;z-index:2147483647!important;float:none!important;overflow:visible!important;" +
    "opacity:1!important;visibility:visible!important;transform:none!important;translate:none!important;rotate:none!important;" +
    "scale:none!important;zoom:1!important;filter:none!important;clip-path:none!important;mask:none!important;contain:none!important;" +
    // The host stays where it is and lets clicks through; the bar inside it is what moves away.
    "pointer-events:none!important}" +
    "@keyframes away{to{transform:translateY(-100%)}}" +
    `.bar{pointer-events:auto;animation:away linear both;animation-timeline:scroll(root);animation-range:0 ${STRIP_HEIGHT_PX}px;` +
    `position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;height:100%;box-sizing:border-box;` +
    `background:${PAPER};color:${INK};border-bottom:1px solid ${RULE};font:14px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif}` +
    "details{min-width:0}" +
    `summary{display:flex;align-items:center;gap:10px;height:${STRIP_HEIGHT_PX - 1}px;padding:0 4px 0 16px;cursor:pointer;list-style:none}` +
    "summary::-webkit-details-marker{display:none}" +
    `.icon{flex:none;width:18px;height:18px;border-radius:50%;background:${INK};color:#fff;` +
    "font:700 12px/18px Georgia,serif;text-align:center}" +
    ".what{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    `.how,.go{flex:none;padding:3px 12px;border-radius:6px;background:${INK};color:#fff;font-weight:600;white-space:nowrap}` +
    "summary:hover .how,.go:hover{background:#3a4380}" +
    ".go{margin:0 0 0 8px;text-decoration:none}" +
    `.go:focus-visible{outline:2px solid ${INK};outline-offset:2px}` +
    ".more{flex:none;font-weight:600;text-decoration:underline;text-underline-offset:2px;white-space:nowrap}" +
    "details[open] .more{display:none}" +
    `summary:focus-visible{outline:2px solid ${INK};outline-offset:-2px}` +
    `details[open] .how{background:transparent;color:${INK};box-shadow:inset 0 0 0 1px rgba(35,42,89,.45)}` +
    // Opened, the explanation drops down over the page; it is asked for, and closes again.
    `.steps{position:absolute;top:100%;left:0;right:0;padding:4px 16px 14px 44px;background:${PAPER};` +
    `border-bottom:1px solid ${RULE};box-shadow:0 10px 18px -8px rgba(35,42,89,.35)}` +
    ".steps p{margin:0 0 8px;max-width:44em}" +
    ".steps ol{margin:0;padding-left:1.3em;max-width:44em}.steps li{margin:4px 0}" +
    ".from{margin:10px 0 0!important;color:rgba(35,42,89,.7);font-size:13px}" +
    `a{color:${INK};font-weight:600;text-decoration:underline;text-underline-offset:2px}` +
    "a:hover{text-decoration-thickness:2px}" +
    `::slotted(input){all:initial!important;display:block!important;appearance:none!important;width:36px!important;height:${STRIP_HEIGHT_PX - 1}px!important;` +
    `cursor:pointer!important;opacity:.7!important;background:${CROSS}!important;background-size:12px 12px!important;background-position:center!important;background-repeat:no-repeat!important}` +
    "::slotted(input:hover){opacity:1!important}" +
    `::slotted(input:focus-visible){opacity:1!important;outline:2px solid ${INK}!important;outline-offset:-5px!important;border-radius:9px!important}` +
    "b{font-weight:700}" +
    (twoRows
      ? `@media (max-width:${NARROW_WINDOW_PX}px){:host{height:${narrowHeight}px!important}` +
        `.bar{animation-range:0 ${narrowHeight}px;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:${STRIP_HEIGHT_PX - 1}px auto;align-items:start}` +
        // The whole first row opens the explanation; its label gives way to the message.
        ".more{display:none}.go{grid-row:2;grid-column:1/-1;justify-self:start;margin:1px 0 0 44px}}"
      : "")
  );
}

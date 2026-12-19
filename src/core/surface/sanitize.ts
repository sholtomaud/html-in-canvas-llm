// Makes model-written HTML safe to put in the page. The page's Content
// Security Policy already blocks inline scripts and outside resources; this
// removes them from the markup as well, so nothing tries to run or load.

const BLOCKED = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'link',
  'meta',
  'base',
  'portal',
  'noscript',
  'template',
]);
const URL_ATTRIBUTES = new Set([
  'href',
  'src',
  'xlink:href',
  'action',
  'formaction',
  'srcset',
  'poster',
  'background',
]);
const SAFE_URL =
  /^(https?:|mailto:|#|data:image\/(png|gif|jpe?g|webp|svg\+xml);)/i;

/** Returns a fragment of the sanitized markup, detached from the document. */
export function sanitizeHtml(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = html; // inert: nothing in a template runs or loads
  const walker = document.createTreeWalker(
    template.content,
    NodeFilter.SHOW_ELEMENT
  );
  const remove: Element[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node as Element;
    if (BLOCKED.has(element.localName)) {
      remove.push(element);
      continue;
    }
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      // Browsers ignore control characters and spaces inside a URL scheme.
      const value = Array.from(attribute.value)
        .filter((c) => c.charCodeAt(0) > 32)
        .join('');
      if (name.startsWith('on')) element.removeAttribute(attribute.name);
      else if (URL_ATTRIBUTES.has(name) && value && !SAFE_URL.test(value))
        element.removeAttribute(attribute.name);
      else if (
        name === 'style' &&
        /url\s*\(|expression\s*\(/i.test(attribute.value)
      ) {
        element.setAttribute(
          'style',
          attribute.value.replace(
            /url\s*\([^)]*\)|expression\s*\([^)]*\)/gi,
            'none'
          )
        );
      }
    }
    if (element.localName === 'a') {
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'noopener noreferrer');
    }
  }
  remove.forEach((element) => element.remove());
  return template.content;
}

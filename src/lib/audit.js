// Loads the preview at desktop and phone widths in hidden frames and collects what the page
// reports about itself: errors, missing sections, content wider than the screen, broken images.
// The orchestrator uses this in its review.
const WIDTHS = [1280, 390];

export function runAudit(siteId, timeoutMs = 20000) {
  return new Promise((resolve) => {
    const frames = [];
    const results = new Map();
    let finished = false;
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-20000px;top:0;width:0;height:0;overflow:hidden;';
    document.body.appendChild(host);

    function done() {
      if (finished) return;
      finished = true;
      window.removeEventListener('message', onMessage);
      host.remove();
      resolve(WIDTHS.map((w) => results.get(w)).filter(Boolean));
    }

    function onMessage(event) {
      const index = frames.findIndex((f) => f.contentWindow === event.source);
      if (index < 0 || event.data?.type !== 'site-audit') return;
      results.set(WIDTHS[index], { ...event.data, width: WIDTHS[index] });
      if (results.size === WIDTHS.length) done();
    }
    window.addEventListener('message', onMessage);

    for (const width of WIDTHS) {
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.style.cssText = `width:${width}px;height:900px;border:0;`;
      frame.src = `/preview/${siteId}?audit=1&w=${width}&t=${Date.now()}`;
      frames.push(frame);
      host.appendChild(frame);
    }
    setTimeout(done, timeoutMs);
  });
}

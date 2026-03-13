import type { FastifyPluginAsync } from 'fastify'

/**
 * Serves /embed.js — the one-liner snippet customers paste into their sites.
 *
 * Usage on the customer's page:
 *   <script src="http://localhost:3000/embed.js" data-form-id="default"></script>
 *
 * The script:
 *   1. Reads data-form-id from its own <script> tag
 *   2. Injects an <iframe> pointing to GET /public/forms/:formId
 *   3. Listens for sf-resize postMessages to auto-resize the iframe
 */
export const embedRoutes: FastifyPluginAsync = async (app) => {
  app.get('/embed.js', async (request, reply) => {
    // Derive host dynamically so it works in any environment without config
    const proto =
      (request.headers['x-forwarded-proto'] as string | undefined) ??
      ((request.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http')
    const host = request.headers.host ?? 'localhost:3000'
    const origin = `${proto}://${host}`

    const js = buildEmbedScript(origin)

    return reply
      .header('Content-Type', 'application/javascript; charset=utf-8')
      .header('Cache-Control', 'public, max-age=300') // 5-minute browser cache
      .header('Access-Control-Allow-Origin', '*')
      .send(js)
  })
}

function buildEmbedScript(origin: string): string {
  // NOTE: origin is server-derived (not user input), safe to inline.
  return `(function(){
  var s=document.currentScript||(function(){var t=document.getElementsByTagName('script');return t[t.length-1];})();
  var id=s.getAttribute('data-form-id')||'default';
  var host='${origin}';

  // Container div
  var wrap=document.createElement('div');
  wrap.id='sf-form-'+id;
  wrap.style.cssText='width:100%;';

  // iframe
  var ifr=document.createElement('iframe');
  ifr.src=host+'/public/forms/'+id;
  ifr.id='sf-iframe-'+id;
  ifr.style.cssText='width:100%;border:0;min-height:320px;overflow:hidden;display:block;';
  ifr.scrolling='no';
  ifr.title='Contact Form';
  ifr.setAttribute('loading','lazy');

  wrap.appendChild(ifr);
  s.parentNode.insertBefore(wrap,s.nextSibling);

  // Auto-resize via postMessage
  window.addEventListener('message',function(e){
    if(e.data&&e.data.type==='sf-resize'&&e.data.formId===id){
      ifr.style.height=e.data.height+'px';
    }
  });
})();`
}

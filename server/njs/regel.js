// The content policy of everything in a mockup folder. No imports; the same bytes run in nginx (njs) and in Node.
// No policy can stop a page from leading its own tab elsewhere: what a script in it can read, it can also carry out. So a mockup
// may only load its own folder, named by its path. In the server image it shares its origin with the site and with the mockups of
// every other project, and 'self' would mean all of them.

// What may stand in front of a path in a policy. A literal IPv6 address may not: browsers drop such a source.
const ADRESSE = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/i;
const SANDKASTEN = 'sandbox allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-pointer-lock';
// encodeURIComponent leaves these; the browser decodes both sides before it compares them
const kodiert = (pfad) => pfad.replace(/[!'()*]/g, (z) => '%' + z.charCodeAt(0).toString(16).toUpperCase());

/**
 * The policy for the files of one project, or null when this address cannot be named in one: then nothing of the folder may
 * be sent. adresse: host and port as the browser asked for them. pfad: the project, percent-encoded.
 * brauchen: only for the start page of a Mockup-Zentrale, the files of the site its frame needs, by kind: { skript, stil,
 * schrift, bild, rahmen, fragen }, each a list of paths. Where it has a frame of the site (the library), that one may lead the
 * window after a click; a frame gets such a right only when the page around it has it too.
 * haupt: host and port of the site where the mockups have another one, for the frame and for what may be asked there (fragen).
 */
function mockup(adresse, pfad, brauchen, haupt) {
  if (typeof adresse !== 'string' || !ADRESSE.test(adresse)) return null;
  const eigen = adresse + '/' + kodiert(pfad) + '/', mehr = brauchen || {};
  const von = (art, host) => (mehr[art] || []).map((weg) => host + weg), quellen = (art) => [eigen + 'mockups/'].concat(von(art, adresse)).join(' ');
  return ["default-src 'none'",
    'script-src ' + quellen('skript') + " 'unsafe-inline' data: blob:",
    'style-src ' + quellen('stil') + " 'unsafe-inline' data: blob:",
    'img-src ' + quellen('bild') + ' ' + eigen + '_marke/ data: blob:',
    'font-src ' + quellen('schrift') + ' data: blob:',
    'media-src ' + quellen('') + ' data: blob:',
    'frame-src ' + [eigen + 'mockups/'].concat(von('rahmen', haupt || adresse)).join(' ') + ' data: blob:',
    "worker-src 'none'", 'manifest-src ' + quellen(''), 'connect-src ' + (von('fragen', haupt || adresse).join(' ') || "'none'"), "form-action 'none'", "object-src 'none'",
    'base-uri ' + quellen(''), "frame-ancestors 'self'",
    SANDKASTEN + (mehr.rahmen ? ' allow-top-navigation-by-user-activation' : '')].join('; ');
}

export default { mockup };

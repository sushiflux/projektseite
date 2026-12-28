// The one naming rule: folder name -> address. No imports; the same bytes run in nginx (njs) and in Node.
// njs has no String.prototype.normalize, so a letter followed by a combining mark is joined here: per mark, pairs of
// plain letter and joined letter (the Latin letters up to U+017F). Other scripts stay as they are, equal in both programs.
const ZEICHEN = {
  '\u0300': 'aàeèiìoòuù',
  '\u0301': 'aáeéiíoóuúyýcćlĺnńrŕsśzź',
  '\u0302': 'aâeêiîoôuûcĉgĝhĥjĵsŝwŵyŷ',
  '\u0303': 'aãnñoõiĩuũ',
  '\u0308': 'aäeëiïoöuüyÿ',
  '\u030a': 'aåuů',
  '\u0327': 'cçgģkķlļnņrŗsştţ',
  '\u0304': 'aāeēiīoōuū',
  '\u0306': 'aăeĕgğiĭoŏuŭ',
  '\u0328': 'aąeęiįuų',
  '\u0307': 'cċeėgġzż',
  '\u030c': 'cčdďeělľnňrřsštťzž',
  '\u030b': 'oőuű',
};

/** Folder name in lower case, accents as single characters. */
function slug(ordner) {
  return String(ordner).toLowerCase().replace(/([a-z])([\u0300-\u0328])/g, function (paar, buchstabe, marke) {
    const liste = ZEICHEN[marke] || '';
    for (let i = 0; i < liste.length; i += 2) if (liste[i] === buchstabe) return liste[i + 1];
    return paar;
  });
}

/** The same, percent-encoded for an address. */
function pfad(ordner) {
  return encodeURIComponent(slug(ordner));
}

export default { slug, pfad };

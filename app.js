// Rejseapp – webudgave til iPhone
// Åbne kilder: OpenStreetMap (Nominatim + Overpass), Wikipedia, Wikivoyage, X-Wines (CC0).
// Ingen Google, ingen reklame, ingen sporing. Alt gemmes kun på telefonen.
'use strict';

// ---------- Hjælpere ----------
const enc = encodeURIComponent;
const lager = {
  hent(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  gem(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  slet(k) { try { localStorage.removeItem(k); } catch {} }
};

async function hentJSON(url, opts = {}, timeout = 30000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeout);
  try {
    const r = await fetch(url, { ...opts, signal: c.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

function afstand(a, b, c, d) {
  const R = 6371000, r = x => x * Math.PI / 180;
  const dLat = r(c - a), dLon = r(d - b);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const visAfstand = m => m == null ? '' : m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km';
const normNavn = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/^(the|il|la|le|lo|el|les|der|die|das|ristorante|trattoria|osteria|restaurant|cafe|caffe|bar)\s+/, '')
  .replace(/[^a-z0-9]/g, '');
const html = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Wikitekst (Wikivoyage) ----------
function skabeloner(tekst) {
  const ud = [];
  let i = 0;
  while ((i = tekst.indexOf('{{', i)) !== -1) {
    let d = 0, j = i;
    for (; j < tekst.length - 1; j++) {
      if (tekst[j] === '{' && tekst[j + 1] === '{') { d++; j++; }
      else if (tekst[j] === '}' && tekst[j + 1] === '}') { d--; j++; if (d === 0) break; }
    }
    ud.push({ start: i, indhold: tekst.slice(i + 2, j - 1) });
    i = j + 1;
  }
  return ud;
}

function parametre(indhold) {
  const dele = [];
  let d = 0, start = 0;
  for (let i = 0; i < indhold.length; i++) {
    const c = indhold[i], n = indhold[i + 1];
    if ((c === '{' && n === '{') || (c === '[' && n === '[')) { d++; i++; }
    else if ((c === '}' && n === '}') || (c === ']' && n === ']')) { d--; i++; }
    else if (c === '|' && d === 0) { dele.push(indhold.slice(start, i)); start = i + 1; }
  }
  dele.push(indhold.slice(start));
  const navn = dele.shift().trim().toLowerCase();
  const p = {};
  for (const del of dele) {
    const k = del.indexOf('=');
    if (k > 0) p[del.slice(0, k).trim().toLowerCase()] = del.slice(k + 1).trim();
  }
  return { navn, p };
}

function rens(t) {
  if (!t) return '';
  let s = t;
  for (let n = 0; n < 4 && s.includes('{{'); n++) s = s.replace(/\{\{[^{}]*\}\}/g, '');
  return s
    .replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '').replace(/<[^>]+>/g, '')
    .replace(/\[\[(?:File|Image|Fil|Datei|Fichier|Kategori|Category):[^\]]*\]\]/gi, '')
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1').replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+\s([^\]]+)\]/g, '$1').replace(/\[https?:\/\/[^\]]+\]/g, '')
    .replace(/'{2,}/g, '').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ').trim();
}

const prisAfsnit = [
  [1, /budget|cheap|billig|economico|günstig|bon marché|barato/i],
  [2, /mid-?range|moderate|mellem|medio|mittel|moyen|moderado/i],
  [3, /splurge|expensive|luksus|dyr|caro|lusso|gehoben|cher|alto/i]
];

/** Alle opslag fra en Wikivoyage-side: see/do/eat/drink/sleep/buy/listing */
function wvPoster(wikitekst, artikel) {
  const overskrifter = [];
  const re = /^(={2,4})\s*(.+?)\s*\1\s*$/gm;
  let m;
  while ((m = re.exec(wikitekst))) overskrifter.push({ pos: m.index, niveau: m[1].length, tekst: rens(m[2]) });
  const typer = new Set(['see', 'do', 'eat', 'drink', 'sleep', 'buy', 'listing', 'vcard']);
  const ud = [];
  for (const s of skabeloner(wikitekst)) {
    const { navn, p } = parametre(s.indhold);
    if (!typer.has(navn) || !p.name) continue;
    let type = navn;
    if (navn === 'listing' || navn === 'vcard') type = (p.type || 'listing').toLowerCase();
    const foer = overskrifter.filter(o => o.pos < s.start);
    const hoved = [...foer].reverse().find(o => o.niveau === 2);
    const under = [...foer].reverse().find(o => o.niveau > 2 && (!hoved || o.pos > hoved.pos));
    if (type === 'listing' && hoved) {
      const h = hoved.tekst.toLowerCase();
      type = /eat/.test(h) ? 'eat' : /drink/.test(h) ? 'drink' : /sleep/.test(h) ? 'sleep' : /buy/.test(h) ? 'buy' : /^do/.test(h) ? 'do' : /see/.test(h) ? 'see' : 'listing';
    }
    let prisniveau = null;
    for (const [n, r] of prisAfsnit) if (under && r.test(under.tekst)) prisniveau = n;
    const lat = parseFloat(p.lat), lon = parseFloat(p.long ?? p.lon);
    ud.push({
      type, navn: rens(p.name), alt: rens(p.alt), lat: isFinite(lat) ? lat : null, lon: isFinite(lon) ? lon : null,
      url: (p.url || '').trim() || null, adresse: rens(p.address), pris: rens(p.price), tider: rens(p.hours),
      tekst: rens(p.content || p.description), telefon: rens(p.phone), artikel,
      afsnit: under ? under.tekst : (hoved ? hoved.tekst : ''), prisniveau
    });
  }
  return ud;
}

/** Bydele fra {{Regionlist}} */
function wvBydele(wikitekst) {
  const ud = [];
  for (const s of skabeloner(wikitekst)) {
    const { navn, p } = parametre(s.indhold);
    if (navn !== 'regionlist') continue;
    for (let i = 1; i < 30; i++) {
      const rn = p[`region${i}name`];
      if (!rn) continue;
      const link = rn.match(/\[\[([^\]|]+)/);
      ud.push({ navn: rens(rn), titel: link ? link[1].trim() : null, tekst: rens(p[`region${i}description`] || '') });
    }
  }
  return ud;
}

function wvIntro(wikitekst) {
  const forste = wikitekst.search(/^==[^=]/m);
  const t = rens(forste > 0 ? wikitekst.slice(0, forste) : wikitekst.slice(0, 3000));
  return t.split(/\n+/).map(x => x.trim()).filter(x => x.length > 40).join('\n\n');
}

function wvAfsnit(wikitekst, navn) {
  const re = new RegExp('^==\\s*' + navn + '\\s*==\\s*$', 'mi');
  const m = re.exec(wikitekst);
  if (!m) return '';
  const rest = wikitekst.slice(m.index + m[0].length);
  const slut = rest.search(/^==[^=]/m);
  const del = slut >= 0 ? rest.slice(0, slut) : rest;
  // Kun prosa, ikke opslag
  return rens(del.replace(/\{\{(see|do|eat|drink|sleep|buy|listing|vcard)[\s\S]*?\}\}/gi, ''))
    .split(/\n+/).filter(x => x.trim().length > 50 && !/^=/.test(x)).slice(0, 4).join('\n\n');
}

// ---------- Vine (X-Wines) ----------
const lokaleNavne = {
  'Tuscany': ['Toscana', 'Chianti', 'Brunello di Montalcino', 'Rosso di Montalcino', 'Vino Nobile di Montepulciano', 'Bolgheri', 'Vernaccia di San Gimignano', 'Carmignano', 'Morellino di Scansano', 'Maremma', 'Vin Santo'],
  'Florence': ['Firenze', 'Chianti', 'Chianti Rufina', 'Carmignano', 'Pomino'],
  'Piedmont': ['Piemonte', 'Langhe', 'Barolo', 'Barbaresco', 'Barbera', 'Dolcetto', 'Gavi', 'Roero', 'Asti', 'Gattinara'],
  'Sicily': ['Sicilia', 'Etna', 'Marsala', 'Nero d\'Avola'], 'Sardinia': ['Sardegna', 'Cannonau', 'Vermentino di Gallura'],
  'Lombardy': ['Lombardia', 'Franciacorta', 'Valtellina', 'Oltrepò Pavese'], 'Apulia': ['Puglia', 'Salento', 'Primitivo di Manduria'],
  'Lazio': ['Lazio', 'Frascati', 'Castelli Romani', 'Cesanese', 'Est! Est!! Est!!!', 'Roma'],
  'Rome': ['Roma', 'Frascati', 'Castelli Romani'],
  'Veneto': ['Veneto', 'Valpolicella', 'Amarone', 'Soave', 'Prosecco', 'Bardolino', 'Lugana'],
  'Venice': ['Venezia', 'Prosecco', 'Valpolicella', 'Soave'],
  'Campania': ['Campania', 'Taurasi', 'Fiano di Avellino', 'Greco di Tufo', 'Falanghina'], 'Naples': ['Napoli', 'Vesuvio', 'Falanghina'],
  'Umbria': ['Umbria', 'Montefalco', 'Orvieto'], 'Marche': ['Marche', 'Verdicchio'], 'Abruzzo': ['Abruzzo', 'Montepulciano d\'Abruzzo'],
  'Trentino-Alto Adige/Südtirol': ['Trentino', 'Alto Adige', 'Südtirol'], 'Friuli-Venezia Giulia': ['Friuli', 'Collio'],
  'Emilia-Romagna': ['Emilia', 'Romagna', 'Lambrusco'], 'Liguria': ['Liguria', 'Cinque Terre'], 'Milan': ['Milano', 'Franciacorta'],
  'Île-de-France': ['Île-de-France', 'Paris', 'Champagne', 'Chablis'], 'Paris': ['Paris', 'Champagne'],
  'Bourgogne-Franche-Comté': ['Bourgogne', 'Chablis', 'Côte de Nuits', 'Côte de Beaune', 'Mâcon', 'Jura'],
  'Nouvelle-Aquitaine': ['Bordeaux', 'Médoc', 'Saint-Émilion', 'Pomerol', 'Sauternes', 'Graves', 'Cognac'],
  'Occitanie': ['Languedoc', 'Roussillon', 'Corbières', 'Minervois', 'Cahors'],
  'Auvergne-Rhône-Alpes': ['Rhône', 'Beaujolais', 'Savoie', 'Côte-Rôtie', 'Hermitage', 'Crozes-Hermitage'],
  'Provence-Alpes-Côte d\'Azur': ['Provence', 'Bandol', 'Châteauneuf-du-Pape', 'Côtes du Rhône', 'Gigondas'],
  'Grand Est': ['Alsace', 'Champagne'], 'Centre-Val de Loire': ['Loire', 'Sancerre', 'Vouvray', 'Chinon'],
  'Pays de la Loire': ['Loire', 'Muscadet', 'Anjou', 'Saumur'],
  'Community of Madrid': ['Madrid', 'Vinos de Madrid', 'La Mancha', 'Ribera del Duero', 'Toro'],
  'Madrid': ['Madrid', 'Vinos de Madrid', 'Ribera del Duero', 'La Mancha'],
  'Catalonia': ['Catalunya', 'Penedès', 'Priorat', 'Montsant', 'Cava'], 'Barcelona': ['Penedès', 'Cava', 'Priorat'],
  'Andalusia': ['Andalucía', 'Jerez', 'Montilla', 'Málaga'], 'Castile and León': ['Castilla y León', 'Ribera del Duero', 'Rueda', 'Toro', 'Bierzo'],
  'Castilla-La Mancha': ['La Mancha', 'Valdepeñas'], 'La Rioja': ['Rioja'], 'Basque Country': ['País Vasco', 'Txakoli', 'Rioja Alavesa'],
  'Galicia': ['Galicia', 'Rías Baixas', 'Ribeiro', 'Valdeorras'], 'Valencian Community': ['Valencia', 'Utiel-Requena', 'Alicante'],
  'Lisbon': ['Lisboa', 'Setúbal', 'Colares'], 'Porto': ['Porto', 'Douro', 'Vinho Verde'],
  'Bavaria': ['Franken'], 'Rhineland-Palatinate': ['Pfalz', 'Mosel', 'Rheinhessen', 'Nahe', 'Ahr'],
  'Baden-Württemberg': ['Baden', 'Württemberg'], 'Hesse': ['Rheingau'],
  'Lower Austria': ['Niederösterreich', 'Wachau', 'Kamptal', 'Kremstal'], 'Vienna': ['Wien'],
  'Capital Region of Denmark': ['Danmark'], 'Region Zealand': ['Danmark']
};
const fyldord = new Set(['wine', 'wines', 'vino', 'vin', 'wein', 'doc', 'docg', 'region', 'province', 'city', 'the']);

function vinOrd(steder) {
  const ud = [];
  const tilfoej = t => {
    t = (t || '').replace(/^(Community of|Region of|Metropolitan City of|Province of)\s+/i, '').trim();
    if (t.length >= 4 && !fyldord.has(t.toLowerCase()) && !ud.some(x => x.toLowerCase() === t.toLowerCase())) ud.push(t);
  };
  for (const s of steder) {
    if (!s) continue;
    tilfoej(s);
    for (const l of (lokaleNavne[s] || [])) tilfoej(l);
  }
  return ud;
}

const vinTyper = { Red: 'Rødvin', White: 'Hvidvin', 'Rosé': 'Rosé', Sparkling: 'Mousserende', Dessert: 'Dessertvin', 'Dessert/Port': 'Dessertvin' };
const vinFarve = { 'Rødvin': '#8f1d2c', 'Hvidvin': '#d4b84a', 'Rosé': '#e58fa8', 'Mousserende': '#e8d36a', 'Dessertvin': '#d98a2b' };
const madOrd = {
  'Beef': 'oksekød', 'Lamb': 'lam', 'Veal': 'kalv', 'Pork': 'svinekød', 'Poultry': 'fjerkræ', 'Game Meat': 'vildt',
  'Cured Meat': 'pålæg', 'Grilled': 'grillmad', 'Pasta': 'pasta', 'Pizza': 'pizza', 'Risotto': 'risotto',
  'Rich Fish': 'fed fisk', 'Lean Fish': 'mager fisk', 'Fish': 'fisk', 'Shellfish': 'skaldyr', 'Seafood': 'fisk og skaldyr',
  'Vegetarian': 'vegetar', 'Mushrooms': 'svampe', 'Salad': 'salat', 'Appetizer': 'forret', 'Aperitif': 'aperitif',
  'Snack': 'snacks', 'Soft Cheese': 'blød ost', 'Hard Cheese': 'hård ost', 'Blue Cheese': 'blåskimmelost',
  'Maturated Cheese': 'lagret ost', 'Goat Cheese': 'gedeost', 'Mild Cheese': 'mild ost', 'Spicy Food': 'stærk mad',
  'Tomato Dishes': 'tomatretter', 'Sweet Dessert': 'sød dessert', 'Fruit Dessert': 'frugtdessert', 'Fruit': 'frugt',
  'Cake': 'kage', 'Chocolate': 'chokolade', 'Cream': 'fløde', 'Dessert': 'dessert'
};

/** Rækker: [id, navn, type, druer, mad, region, producent, web, snit, antal, score] – sorteret efter score */
function findVine(raekker, steder) {
  const ord = vinOrd(steder).map(o => o.toLowerCase());
  const regionale = raekker.filter(r => {
    const reg = (r[5] || '').toLowerCase(), navn = (r[1] || '').toLowerCase();
    return ord.some(o => reg.includes(o) || navn.includes(o));
  }).slice(0, 80);
  if (regionale.length >= 5) return { vine: regionale, omfang: 'region' };
  const kendte = new Set(regionale.map(r => r[0]));
  const landets = raekker.filter(r => r[9] >= 20 && !kendte.has(r[0])).slice(0, 40);
  return { vine: regionale.concat(landets), omfang: regionale.length ? 'region+land' : 'land' };
}

// ---------- OSM-typer ----------
const kulturTyper = {
  museum: ['Museum', '#7b3fa0'], gallery: ['Galleri', '#c0397b'], theatre: ['Teater', '#d1493f'],
  arts_centre: ['Kulturhus', '#d1493f'], cinema: ['Biograf', '#8a5a44'], concert_hall: ['Koncertsal', '#2f7fd1'],
  music_venue: ['Spillested', '#2f7fd1'], library: ['Bibliotek', '#5b7b3a'], attraction: ['Seværdighed', '#e07a2f'],
  viewpoint: ['Udsigt', '#2a9d8f'], castle: ['Slot og borg', '#8d6e63'], palace: ['Slot og borg', '#8d6e63'],
  monument: ['Monument', '#607d8b'], memorial: ['Monument', '#607d8b'], ruins: ['Ruiner', '#795548'],
  archaeological_site: ['Ruiner', '#795548'], church: ['Kirke', '#455a64'], place_of_worship: ['Kirke', '#455a64']
};
const madTyper = { restaurant: 'Restaurant', cafe: 'Café', bar: 'Bar', pub: 'Pub', biergarten: 'Ølhave', ice_cream: 'Is', wine_bar: 'Vinbar' };
const koekkener = {
  italian: 'Italiensk', pizza: 'Pizza', french: 'Fransk', spanish: 'Spansk', tapas: 'Tapas', japanese: 'Japansk',
  sushi: 'Sushi', chinese: 'Kinesisk', indian: 'Indisk', thai: 'Thai', vietnamese: 'Vietnamesisk', mexican: 'Mexicansk',
  greek: 'Græsk', turkish: 'Tyrkisk', lebanese: 'Libanesisk', danish: 'Dansk', nordic: 'Nordisk', german: 'Tysk',
  regional: 'Lokalt køkken', local: 'Lokalt køkken', seafood: 'Fisk og skaldyr', fish: 'Fisk og skaldyr',
  vegetarian: 'Vegetar', vegan: 'Vegansk', burger: 'Burger', steak_house: 'Steakhouse', kebab: 'Kebab',
  coffee_shop: 'Kaffe', ice_cream: 'Is', portuguese: 'Portugisisk', korean: 'Koreansk', american: 'Amerikansk',
  middle_eastern: 'Mellemøstlig', international: 'Internationalt', sandwich: 'Sandwich', bakery: 'Bageri', wine: 'Vin'
};
const smagTyper = { wine: 'Vinhandel', alcohol: 'Vin & spiritus', cheese: 'Ost', deli: 'Delikatesser', pastry: 'Konditori',
  chocolate: 'Chokolade', beverages: 'Drikkevarer', winery: 'Vingård', brewery: 'Bryggeri', butcher: 'Slagter', bakery: 'Bageri' };

function osmTilSted(e, midt) {
  const t = e.tags || {};
  const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
  if (!t.name || lat == null) return null;
  const basis = {
    id: 'osm' + e.type[0] + e.id, navn: t['name:da'] || t.name, lokaltNavn: t.name, lat, lon,
    afstand: afstand(midt.lat, midt.lon, lat, lon),
    adresse: [t['addr:street'] && (t['addr:street'] + ' ' + (t['addr:housenumber'] || '')).trim(), t['addr:city']].filter(Boolean).join(', '),
    web: t.website || t['contact:website'] || null, telefon: t.phone || t['contact:phone'] || null,
    tider: t.opening_hours || null, wikipedia: t.wikipedia || null, wikidata: t.wikidata || null
  };
  const am = t.amenity, to = t.tourism, hi = t.historic, sh = t.shop, cr = t.craft;
  if (to && ['hotel', 'guest_house', 'hostel', 'motel', 'apartment'].includes(to)) {
    const navne = { hotel: 'Hotel', guest_house: 'Gæstehus/B&B', hostel: 'Hostel', motel: 'Motel', apartment: 'Lejlighed' };
    return { ...basis, kat: 'hoteller', type: navne[to], stjerner: parseInt(t.stars) || null, farve: '#16697a' };
  }
  if (am && madTyper[am]) {
    const k = (t.cuisine || '').split(/[;,]/).map(x => x.trim().toLowerCase()).filter(Boolean);
    const koekken = k.map(x => koekkener[x] || (x[0].toUpperCase() + x.slice(1).replace(/_/g, ' ')));
    const type = am === 'bar' && /wine/.test(t.cuisine || t.drink || '') ? 'Vinbar' : madTyper[am];
    return { ...basis, kat: 'mad', type, koekken, farve: am === 'restaurant' ? '#e07a2f' : am === 'cafe' ? '#8a5a44' : '#7b3fa0',
      egenskaber: [t.outdoor_seating === 'yes' && 'Udendørs', t['diet:vegetarian'] === 'yes' && 'Vegetar', t['diet:vegan'] === 'yes' && 'Vegansk'].filter(Boolean) };
  }
  if ((sh && smagTyper[sh]) || (cr && smagTyper[cr])) {
    return { ...basis, kat: 'smag', type: smagTyper[sh || cr], farve: '#7b3fa0' };
  }
  const nogle = to === 'museum' || to === 'gallery' || to === 'attraction' || to === 'viewpoint' ? to
    : am && kulturTyper[am] ? am : hi && kulturTyper[hi] ? hi : null;
  if (nogle) {
    const [type, farve] = kulturTyper[nogle];
    return { ...basis, kat: 'kultur', type, farve, kendt: (t.wikipedia ? 2 : 0) + (t.wikidata ? 1 : 0) };
  }
  return null;
}

// ---------- Sammenfletning af Wikivoyage og OSM ----------
function flet(osm, wv, midt, kat) {
  const ud = osm.map(s => ({ ...s }));
  for (const p of wv) {
    const n = normNavn(p.navn), alt = normNavn(p.alt);
    if (!n) continue;
    let match = ud.find(s => {
      const m = normNavn(s.navn), l = normNavn(s.lokaltNavn);
      const ens = m === n || l === n || (alt && (m === alt || l === alt)) ||
        (n.length > 5 && m.length > 5 && (m.includes(n) || n.includes(m)));
      if (!ens) return false;
      return p.lat == null || afstand(p.lat, p.lon, s.lat, s.lon) < 400;
    });
    if (match) {
      match.anbefalet = true;
      match.tekst = match.tekst || p.tekst;
      match.pris = match.pris || p.pris;
      match.prisniveau = match.prisniveau || p.prisniveau;
      match.tider = match.tider || p.tider;
      match.web = match.web || p.url;
      match.wvAfsnit = p.afsnit;
    } else {
      ud.push({
        id: 'wv' + n + (p.lat || ''), navn: p.navn, lat: p.lat, lon: p.lon, kat,
        afstand: p.lat != null ? afstand(midt.lat, midt.lon, p.lat, p.lon) : null,
        type: kat === 'mad' ? (p.type === 'drink' ? 'Bar' : 'Restaurant') : kat === 'hoteller' ? 'Hotel' : (p.afsnit || 'Oplevelse'),
        koekken: [], adresse: p.adresse, web: p.url, tider: p.tider, telefon: p.telefon, tekst: p.tekst,
        pris: p.pris, prisniveau: p.prisniveau, anbefalet: true, wvAfsnit: p.afsnit,
        farve: kat === 'mad' ? '#e07a2f' : kat === 'hoteller' ? '#16697a' : '#2a9d8f'
      });
    }
  }
  return ud;
}

// ---------- Eksport til test ----------
if (typeof module !== 'undefined') {
  module.exports = { skabeloner, parametre, rens, wvPoster, wvBydele, wvIntro, wvAfsnit, vinOrd, findVine, osmTilSted, flet, normNavn };
}

// =====================================================================
// Selve appen (kun i browseren)
// =====================================================================
if (typeof document !== 'undefined') (function () {
  const $ = s => document.querySelector(s);
  const FANER = [
    ['kultur', 'Kultur'], ['mad', 'Restauranter'], ['oplevelser', 'Oplevelser'], ['hoteller', 'Hoteller'],
    ['vin', 'Vin & smag'], ['guide', 'Guide'], ['rejse', 'Min rejse']
  ];
  const tilstand = {
    sted: null, data: { kultur: [], mad: [], hoteller: [], smag: [], oplevelser: [], vine: null, guide: null },
    fane: lager.hent('fane', 'kultur'), visning: 'liste', filter: {}, kilder: {}, soegNr: 0
  };
  let kort = null, lag = null;

  // ---------- Faner og visning ----------
  function tegnFaner() {
    const antal = { kultur: tilstand.data.kultur.length, mad: tilstand.data.mad.length, oplevelser: tilstand.data.oplevelser.length,
      hoteller: tilstand.data.hoteller.length, rejse: lager.hent('favoritter', []).length };
    $('#faner').innerHTML = FANER.map(([k, t]) =>
      `<button data-f="${k}" class="${k === tilstand.fane ? 'aktiv' : ''}">${t}${antal[k] ? `<span class="antal">${antal[k]}</span>` : ''}</button>`).join('');
  }
  $('#faner').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    tilstand.fane = b.dataset.f;
    lager.gem('fane', tilstand.fane);
    tilstand.filter = {};
    tegn();
    window.scrollTo(0, 0);
  });
  $('#visningSkift').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    tilstand.visning = b.dataset.v;
    tegn();
  });

  function status() {
    const k = tilstand.kilder;
    const dele = Object.entries(k).map(([navn, s]) =>
      s === 'henter' ? `${navn} …` : s === 'ok' ? '' : `<span class="fejl">${navn}: ${html(s)}</span>`).filter(Boolean);
    $('#status').innerHTML = dele.length ? 'Henter: ' + dele.join(' · ') : '';
  }

  function listeTilFane() {
    const d = tilstand.data;
    if (['kultur', 'mad', 'hoteller', 'oplevelser'].includes(tilstand.fane)) return d[tilstand.fane];
    if (tilstand.fane === 'vin') return d.smag;
    if (tilstand.fane === 'rejse') return lager.hent('favoritter', []);
    return [];
  }

  function filtreret(liste) {
    const f = tilstand.filter;
    let l = liste;
    if (f.type) l = l.filter(s => s.type === f.type);
    if (f.koekken) l = l.filter(s => (s.koekken || []).includes(f.koekken));
    if (f.anbefalet) l = l.filter(s => s.anbefalet);
    if (f.pris) l = l.filter(s => s.prisniveau === f.pris);
    return l;
  }

  function sorter(liste) {
    const l = [...liste];
    if (tilstand.fane === 'kultur') l.sort((a, b) => (b.kendt || 0) + (b.anbefalet ? 3 : 0) - (a.kendt || 0) - (a.anbefalet ? 3 : 0) || (a.afstand ?? 1e9) - (b.afstand ?? 1e9));
    else if (tilstand.fane === 'rejse') l.sort((a, b) => (a.by || '').localeCompare(b.by || ''));
    else l.sort((a, b) => (b.anbefalet ? 1 : 0) - (a.anbefalet ? 1 : 0) || (a.afstand ?? 1e9) - (b.afstand ?? 1e9));
    return l;
  }

  function tegnFiltre(liste) {
    const f = tilstand.filter;
    const chips = [];
    const typer = {};
    liste.forEach(s => { if (s.type) typer[s.type] = (typer[s.type] || 0) + 1; });
    const sorteret = Object.entries(typer).sort((a, b) => b[1] - a[1]).slice(0, 14);
    if (sorteret.length > 1) {
      chips.push(`<button class="chip ${!f.type ? 'aktiv' : ''}" data-k="type" data-v="">Alle</button>`);
      sorteret.forEach(([t, n]) => chips.push(`<button class="chip ${f.type === t ? 'aktiv' : ''}" data-k="type" data-v="${html(t)}">${html(t)} ${n}</button>`));
    }
    if (tilstand.fane === 'mad') {
      if (liste.some(s => s.anbefalet)) chips.push(`<button class="chip ${f.anbefalet ? 'aktiv' : ''}" data-k="anbefalet" data-v="1">★ Anbefalet</button>`);
      [1, 2, 3].forEach(p => { if (liste.some(s => s.prisniveau === p)) chips.push(`<button class="chip ${f.pris === p ? 'aktiv' : ''}" data-k="pris" data-v="${p}">${'€'.repeat(p)}</button>`); });
      const k = {};
      liste.forEach(s => (s.koekken || []).forEach(x => k[x] = (k[x] || 0) + 1));
      Object.entries(k).sort((a, b) => b[1] - a[1]).slice(0, 12).forEach(([x, n]) =>
        chips.push(`<button class="chip ${f.koekken === x ? 'aktiv' : ''}" data-k="koekken" data-v="${html(x)}">${html(x)} ${n}</button>`));
    }
    $('#filtre').innerHTML = chips.join('');
  }
  $('#filtre').addEventListener('click', e => {
    const b = e.target.closest('.chip');
    if (!b) return;
    const k = b.dataset.k, v = b.dataset.v;
    const vaerdi = k === 'pris' ? parseInt(v) : k === 'anbefalet' ? true : v;
    tilstand.filter[k] = tilstand.filter[k] === vaerdi || !v ? undefined : vaerdi;
    tegn();
  });

  function raekke(s) {
    const under = [s.type, (s.koekken || []).slice(0, 2).join(', '), s.prisniveau ? '€'.repeat(s.prisniveau) : '', s.stjerner ? '★'.repeat(s.stjerner) : '']
      .filter(Boolean).join(' · ');
    return `<div class="raekke" data-id="${html(s.id)}">
      <span class="prik" style="background:${s.farve || '#16697a'}"></span>
      <div class="midt"><div class="navn">${html(s.navn)}${s.anbefalet ? '<span class="maerke">Wikivoyage</span>' : ''}${s.kendt >= 2 ? '<span class="maerke">Wikipedia</span>' : ''}</div>
      <div class="under">${html(under)}${s.by && tilstand.fane === 'rejse' ? ' · ' + html(s.by) : ''}</div>
      ${s.tekst ? `<div class="tekst">${html(s.tekst)}</div>` : ''}</div>
      <div class="hoejre">${visAfstand(s.afstand)}</div></div>`;
  }

  let visAntal = 60;
  function tegn() {
    tegnFaner();
    status();
    const fane = tilstand.fane;
    const harListe = ['kultur', 'mad', 'hoteller', 'oplevelser', 'rejse'].includes(fane);
    $('#visningSkift').hidden = !harListe || !tilstand.sted && fane !== 'rejse';
    $('#visningSkift').querySelectorAll('button').forEach(b => b.classList.toggle('aktiv', b.dataset.v === tilstand.visning));
    const visKort = harListe && tilstand.visning === 'kort';
    $('#kort').hidden = !visKort;
    $('#liste').hidden = visKort;

    if (fane === 'vin') { $('#filtre').innerHTML = ''; tegnVin(); $('#kort').hidden = true; $('#liste').hidden = false; return; }
    if (fane === 'guide') { $('#filtre').innerHTML = ''; tegnGuide(); $('#kort').hidden = true; $('#liste').hidden = false; return; }

    const alle = listeTilFane();
    tegnFiltre(alle);
    const liste = sorter(filtreret(alle));
    if (visKort) { tegnKort(liste); return; }

    if (!tilstand.sted && fane !== 'rejse') { $('#liste').innerHTML = forside(); return; }
    if (fane === 'rejse') { $('#liste').innerHTML = rejseFane(liste); return; }
    if (!liste.length) {
      $('#liste').innerHTML = Object.values(tilstand.kilder).includes('henter')
        ? '<p class="lille">Henter …</p>' : '<p class="lille">Intet fundet her. Prøv en større radius.</p>';
      return;
    }
    let ud = '';
    if (fane === 'oplevelser' || (fane === 'mad' && liste.some(s => s.wvAfsnit))) {
      // Grupperet efter Wikivoyage-afsnit / type
      const grupper = {};
      liste.slice(0, visAntal).forEach(s => { const g = fane === 'oplevelser' ? (s.type || 'Andet') : (s.anbefalet ? 'Anbefalet af Wikivoyage' : 'Flere steder'); (grupper[g] = grupper[g] || []).push(s); });
      for (const [g, l] of Object.entries(grupper)) ud += `<div class="gruppe">${html(g)}</div>` + l.map(raekke).join('');
    } else {
      ud = liste.slice(0, visAntal).map(raekke).join('');
    }
    if (liste.length > visAntal) ud += `<button class="knap lys" id="flere">Vis flere (${liste.length - visAntal})</button>`;
    $('#liste').innerHTML = ud;
    const flere = $('#flere');
    if (flere) flere.onclick = () => { visAntal += 60; tegn(); };
  }

  function forside() {
    const gemte = Object.keys(localStorage).filter(k => k.startsWith('gemt:')).map(k => lager.hent(k, null)).filter(Boolean);
    return `<div class="boks"><h3>Velkommen</h3>
      <p>Søg efter en by øverst, eller tryk 📍 for at se, hvad der er omkring dig.</p>
      <p class="lille">Kultur, restauranter, oplevelser, hoteller, lokale vine og en guide – fra OpenStreetMap, Wikipedia, Wikivoyage og X-Wines. Ingen Google, ingen reklame.</p></div>
      ${gemte.length ? `<div class="gruppe">Gemt til brug uden net</div>` + gemte.map(g =>
        `<div class="raekke" data-gemt="${html(g.noegle)}"><span class="prik" style="background:#16697a"></span><div class="midt"><div class="navn">${html(g.sted.navn)}</div><div class="under">Gemt ${new Date(g.tid).toLocaleDateString('da-DK')}</div></div></div>`).join('') : ''}`;
  }

  function rejseFane(liste) {
    if (!liste.length) return '<div class="boks"><h3>Min rejse</h3><p class="lille">Tryk ☆ på et sted for at gemme det her. Listen ligger kun på din telefon og virker uden net.</p></div>';
    let ud = '', by = null;
    for (const s of liste) {
      if (s.by !== by) { by = s.by; ud += `<div class="gruppe">${html(by || 'Andre')}</div>`; }
      ud += raekke({ ...s, afstand: tilstand.sted && s.lat ? afstand(tilstand.sted.lat, tilstand.sted.lon, s.lat, s.lon) : null });
    }
    return ud;
  }

  // ---------- Kort ----------
  function tegnKort(liste) {
    if (typeof L === 'undefined') { $('#kort').innerHTML = '<p class="lille">Kortet kræver net første gang.</p>'; return; }
    if (!kort) {
      kort = L.map('kort', { zoomControl: false });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '© OpenStreetMap'
      }).addTo(kort);
      lag = L.layerGroup().addTo(kort);
    }
    lag.clearLayers();
    const s = tilstand.sted;
    if (s) {
      L.circle([s.lat, s.lon], { radius: tilstand.radius, color: '#16697a', weight: 1, fillOpacity: 0.04 }).addTo(lag);
      L.circleMarker([s.lat, s.lon], { radius: 5, color: '#0f4c5c', fillOpacity: 1 }).addTo(lag);
    }
    const punkter = liste.filter(p => p.lat != null).slice(0, 1500);
    for (const p of punkter) {
      const m = L.circleMarker([p.lat, p.lon], { radius: p.anbefalet || p.kendt >= 2 ? 8 : 6, color: '#fff', weight: 1.5, fillColor: p.farve || '#16697a', fillOpacity: 0.95 });
      m.on('click', () => visDetalje(p));
      m.bindTooltip(p.navn);
      m.addTo(lag);
    }
    setTimeout(() => {
      kort.invalidateSize();
      if (s) kort.setView([s.lat, s.lon], tilstand.radius > 3000 ? 13 : tilstand.radius > 1000 ? 14 : 15);
      else if (punkter.length) kort.fitBounds(punkter.map(p => [p.lat, p.lon]), { padding: [30, 30] });
    }, 50);
  }

  // ---------- Detaljer ----------
  $('#liste').addEventListener('click', e => {
    const g = e.target.closest('[data-gemt]');
    if (g) { aabnGemt(g.dataset.gemt); return; }
    const r = e.target.closest('.raekke[data-id]');
    if (!r) return;
    const s = [...listeTilFane(), ...tilstand.data.oplevelser].find(x => x.id === r.dataset.id);
    if (s) visDetalje(s);
  });
  $('#arkBaggrund').onclick = () => { $('#ark').hidden = true; };

  async function visDetalje(s) {
    const fav = lager.hent('favoritter', []);
    const erFav = fav.some(f => f.id === s.id);
    const ll = s.lat != null ? `&ll=${s.lat},${s.lon}` : '';
    const links = [
      s.web && `<a class="knap" href="${html(s.web)}" target="_blank" rel="noopener">Hjemmeside</a>`,
      `<a class="knap lys" href="https://maps.apple.com/?q=${enc(s.navn)}${ll}" target="_blank">Vis i Kort</a>`,
      s.lat != null && `<a class="knap lys" href="https://maps.apple.com/?daddr=${s.lat},${s.lon}&dirflg=w" target="_blank">Gå dertil</a>`,
      `<a class="knap lys" href="https://duckduckgo.com/?q=${enc(s.navn + ' ' + (tilstand.sted?.by || s.by || ''))}" target="_blank">Søg</a>`
    ].filter(Boolean).join('');
    $('#arkIndhold').innerHTML = `<button class="luk" aria-label="Luk">×</button>
      <div id="dBillede"></div>
      <h2>${html(s.navn)}</h2>
      <div class="lille">${html([s.type, (s.koekken || []).join(', '), s.prisniveau ? '€'.repeat(s.prisniveau) : '', visAfstand(s.afstand)].filter(Boolean).join(' · '))}
        ${s.anbefalet ? '<span class="maerke">Anbefalet af Wikivoyage</span>' : ''}</div>
      <div id="dTekst" style="margin:10px 0">${s.tekst ? `<p>${html(s.tekst)}</p><button class="knap lys" id="dOversaet">Oversæt til dansk</button>` : ''}</div>
      <div class="fakta">
        ${s.adresse ? `<div>📍 ${html(s.adresse)}</div>` : ''}
        ${s.tider ? `<div>🕒 ${html(s.tider)}</div>` : ''}
        ${s.pris ? `<div>💶 ${html(s.pris)}</div>` : ''}
        ${s.telefon ? `<div>📞 <a href="tel:${html(s.telefon)}">${html(s.telefon)}</a></div>` : ''}
        ${(s.egenskaber || []).length ? `<div>✓ ${html(s.egenskaber.join(', '))}</div>` : ''}
      </div>
      <div style="margin-top:10px">${links}</div>
      <button class="knap" id="dFav">${erFav ? '★ Fjern fra Min rejse' : '☆ Gem i Min rejse'}</button>`;
    $('#ark').hidden = false;
    $('#arkIndhold').scrollTop = 0;
    $('#arkIndhold .luk').onclick = () => { $('#ark').hidden = true; };
    $('#dFav').onclick = () => {
      let f = lager.hent('favoritter', []);
      if (f.some(x => x.id === s.id)) f = f.filter(x => x.id !== s.id);
      else f.push({ id: s.id, navn: s.navn, lat: s.lat, lon: s.lon, type: s.type, farve: s.farve, tekst: s.tekst,
        web: s.web, adresse: s.adresse, tider: s.tider, koekken: s.koekken, by: tilstand.sted?.navn || s.by, kat: s.kat });
      lager.gem('favoritter', f);
      $('#ark').hidden = true;
      tegn();
    };
    const ov = $('#dOversaet');
    if (ov) ov.onclick = async () => {
      ov.textContent = 'Oversætter …';
      try { ov.outerHTML = `<p class="oversat">${html(await oversaet(s.tekst))}</p>`; }
      catch (e) { ov.textContent = 'Kunne ikke oversætte: ' + e.message; }
    };
    // Billede og tekst fra Wikipedia
    if (s.wikipedia && navigator.onLine) {
      const [sprog, ...titel] = s.wikipedia.split(':');
      try {
        const w = await hentJSON(`https://${sprog}.wikipedia.org/api/rest_v1/page/summary/${enc(titel.join(':'))}`, {}, 10000);
        if (w.thumbnail) $('#dBillede').innerHTML = `<img src="${html(w.originalimage?.source || w.thumbnail.source)}" alt="">`;
        if (w.extract && !s.tekst) {
          $('#dTekst').innerHTML = `<p>${html(w.extract)}</p>${sprog !== 'da' ? '<button class="knap lys" id="dOv2">Oversæt til dansk</button>' : ''}
            <a href="${html(w.content_urls?.mobile?.page || '')}" target="_blank" class="lille">Læs på Wikipedia</a>`;
          const b = $('#dOv2');
          if (b) b.onclick = async () => {
            b.textContent = 'Oversætter …';
            try { b.outerHTML = `<p class="oversat">${html(await oversaet(w.extract, sprog))}</p>`; }
            catch (e) { b.textContent = 'Kunne ikke oversætte'; }
          };
        }
      } catch {}
    }
  }

  // ---------- Oversættelse ----------
  async function oversaet(tekst, fra = 'en') {
    const noegle = 'ov:' + fra + ':' + tekst.slice(0, 200);
    const gemt = lager.hent(noegle, null);
    if (gemt) return gemt;
    let ud;
    const ai = (lager.hent('indst', {}).ai || '').replace(/\/$/, '');
    if (ai) {
      const svar = await hentJSON(ai + '/v1/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'lokal', temperature: 0.2, stream: false,
          messages: [{ role: 'user', content: `Oversæt til naturligt dansk. Svar kun med oversættelsen:\n\n${tekst}` }] })
      }, 180000);
      ud = svar.choices?.[0]?.message?.content?.trim();
    } else {
      const email = lager.hent('indst', {}).email || '';
      const stykker = [];
      let nu = '';
      for (const s of tekst.split(/(?<=[.!?])\s+/)) {
        if ((nu + ' ' + s).length > 450) { if (nu) stykker.push(nu); nu = s.slice(0, 450); }
        else nu = nu ? nu + ' ' + s : s;
      }
      if (nu) stykker.push(nu);
      const dele = [];
      for (const st of stykker.slice(0, 8)) {
        const r = await hentJSON(`https://api.mymemory.translated.net/get?q=${enc(st)}&langpair=${fra}|da${email ? '&de=' + enc(email) : ''}`);
        if (r.responseStatus && r.responseStatus !== 200) throw new Error(r.responseDetails || 'MyMemory-grænse nået');
        dele.push(r.responseData?.translatedText || st);
      }
      ud = dele.join(' ');
    }
    if (!ud) throw new Error('tomt svar');
    lager.gem(noegle, ud);
    return ud;
  }

  // ---------- Vin & smag ----------
  let vinType = 'Alle', vinVis = 15;
  function tegnVin() {
    const d = tilstand.data;
    if (!tilstand.sted) { $('#liste').innerHTML = forside(); return; }
    let ud = '';
    const v = d.vine;
    if (v === null) ud += '<p class="lille">Henter vine …</p>';
    else if (v.mangler) ud += `<div class="boks"><h3>Vine</h3><p class="lille">Der er ingen vindata for dette land endnu.</p></div>`;
    else if (v.vine.length) {
      const typer = ['Alle', ...['Rødvin', 'Hvidvin', 'Rosé', 'Mousserende', 'Dessertvin'].filter(t => v.vine.some(r => vinTyper[r[2]] === t))];
      const viste = v.vine.filter(r => vinType === 'Alle' || vinTyper[r[2]] === vinType);
      const sted = tilstand.sted.regionDa || tilstand.sted.region || tilstand.sted.navn;
      const titel = v.omfang === 'land' ? `Bedst bedømte vine fra ${tilstand.sted.land}` :
        v.omfang === 'region+land' ? `Bedst bedømte vine fra ${sted} og ${tilstand.sted.land}` : `Bedst bedømte vine fra ${sted}`;
      ud += `<div class="boks"><h3>🍷 ${html(titel)}</h3>
        ${v.omfang !== 'region' ? '<p class="lille">Få eller ingen vine fra netop egnen – landets bedste er taget med.</p>' : ''}
        <div id="vinTyper" style="display:flex;gap:6px;overflow-x:auto;margin:6px 0">${typer.map(t => `<button class="chip ${t === vinType ? 'aktiv' : ''}" data-t="${t}">${t}</button>`).join('')}</div>
        ${viste.slice(0, vinVis).map(r => `
          <div style="display:flex;gap:10px;padding:8px 0;border-top:1px solid var(--kant)">
            <span class="prik" style="background:${vinFarve[vinTyper[r[2]]] || '#7b3fa0'}"></span>
            <div style="flex:1;min-width:0"><div class="navn" style="font-weight:650">${html(r[1])}</div>
              <div class="lille">${html([r[6], r[5], vinTyper[r[2]] || r[2]].filter(Boolean).join(' · '))}</div>
              ${r[3] ? `<div style="font-size:13px">Druer: ${html(r[3])}</div>` : ''}
              ${r[4] ? `<div class="lille">Til: ${html(r[4].split(', ').map(m => madOrd[m] || m.toLowerCase()).join(', '))}</div>` : ''}
            </div>
            <div style="text-align:right;white-space:nowrap"><span class="stjerner">★ ${r[8] != null ? r[8].toFixed(1).replace('.', ',') : '–'}</span><div class="lille">${(r[9] || 0).toLocaleString('da-DK')}</div></div>
          </div>`).join('')}
        ${viste.length > vinVis ? `<button class="knap lys" id="flereVine">Vis flere (${viste.length - vinVis})</button>` : ''}
        <p class="lille">Vurderinger 1–5 ★ fra vindrikkere 2012–2021 (X-Wines, CC0). Rækkefølgen vægter antallet af vurderinger.</p></div>`;
    }
    if (d.guide?.drik) ud += `<div class="boks"><h3>Drikke – fra Wikivoyage</h3><p>${html(d.guide.drik)}</p><button class="knap lys" data-ov="drik">Oversæt</button></div>`;
    const smag = d.smag;
    if (smag.length) {
      const grupper = {};
      sorter(smag).forEach(s => (grupper[s.type] = grupper[s.type] || []).push(s));
      ud += `<div class="gruppe">Vinhandlere, ost og delikatesser i nærheden</div>`;
      for (const [g, l] of Object.entries(grupper)) ud += `<div class="gruppe" style="margin-top:8px">${html(g)}</div>` + l.slice(0, 20).map(raekke).join('');
    }
    $('#liste').innerHTML = ud || '<p class="lille">Intet fundet.</p>';
    const vt = $('#vinTyper');
    if (vt) vt.onclick = e => { const b = e.target.closest('.chip'); if (b) { vinType = b.dataset.t; vinVis = 15; tegnVin(); } };
    const fv = $('#flereVine');
    if (fv) fv.onclick = () => { vinVis += 15; tegnVin(); };
    tilknytOversaet();
  }

  function tilknytOversaet() {
    document.querySelectorAll('[data-ov]').forEach(b => b.onclick = async () => {
      const t = tilstand.data.guide?.[b.dataset.ov];
      if (!t) return;
      b.textContent = 'Oversætter …';
      try { b.outerHTML = `<p class="oversat">${html(await oversaet(t))}</p>`; }
      catch (e) { b.textContent = 'Kunne ikke oversætte: ' + e.message; }
    });
  }

  // ---------- Guide ----------
  function tegnGuide() {
    const g = tilstand.data.guide;
    if (!tilstand.sted) { $('#liste').innerHTML = forside(); return; }
    const by = tilstand.sted.navn;
    const yt = q => `https://www.youtube.com/results?search_query=${enc(q)}`;
    let ud = '';
    if (g === null) ud += '<p class="lille">Henter guide fra Wikivoyage …</p>';
    else if (!g?.intro) ud += '<p class="lille">Wikivoyage har ingen artikel om stedet. Prøv en større by i nærheden.</p>';
    else {
      ud += `<div class="boks"><h3>${html(g.titel)}</h3><p style="white-space:pre-line">${html(g.intro)}</p>
        <button class="knap lys" data-ov="intro">Oversæt til dansk</button>
        <a class="knap lys" href="${html(g.url)}" target="_blank">Læs hele guiden</a></div>`;
      if (g.forstaa) ud += `<div class="boks"><h3>Forstå byen</h3><p style="white-space:pre-line">${html(g.forstaa)}</p><button class="knap lys" data-ov="forstaa">Oversæt</button></div>`;
      if (g.bydele?.length) ud += `<div class="gruppe">Bydele</div>` + g.bydele.map(b =>
        `<div class="boks"><b>${html(b.navn)}</b>${b.tekst ? `<div class="lille">${html(b.tekst)}</div>` : ''}
          ${b.titel ? `<a class="lille" href="https://en.m.wikivoyage.org/wiki/${enc(b.titel.replace(/ /g, '_'))}" target="_blank">Wikivoyage</a> · ` : ''}
          <a class="lille" href="${yt(by + ' ' + b.navn)}" target="_blank">Videoer</a></div>`).join('');
      if (g.spis) ud += `<div class="boks"><h3>Mad – fra Wikivoyage</h3><p style="white-space:pre-line">${html(g.spis)}</p><button class="knap lys" data-ov="spis">Oversæt</button></div>`;
    }
    ud += `<div class="boks"><h3>Videoer om ${html(by)}</h3>
      ${['rejseguide', 'travel guide', 'food', 'walking tour', 'architecture', 'history'].map(e => `<a class="knap lys" href="${yt(by + ' ' + e)}" target="_blank">${e}</a>`).join('')}</div>`;
    $('#liste').innerHTML = ud;
    tilknytOversaet();
  }

  // ---------- Søgning ----------
  $('#soegForm').addEventListener('submit', async e => {
    e.preventDefault();
    const q = $('#soeg').value.trim();
    if (!q) return;
    $('#soeg').blur();
    $('#status').textContent = 'Søger …';
    try {
      const r = await hentJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&accept-language=da&q=${enc(q)}`);
      if (!r.length) { $('#status').textContent = 'Fandt ikke stedet.'; return; }
      if (r.length === 1 || r[0].importance > 0.6) { vaelg(r[0]); return; }
      $('#vaelger').hidden = false;
      $('#vaelger').innerHTML = '<div class="gruppe">Mente du</div>' + r.map((x, i) =>
        `<div class="raekke" data-i="${i}"><div class="midt"><div class="navn">${html(x.name || x.display_name.split(',')[0])}</div><div class="under">${html(x.display_name)}</div></div></div>`).join('');
      $('#vaelger').onclick = ev => { const b = ev.target.closest('[data-i]'); if (b) { $('#vaelger').hidden = true; vaelg(r[+b.dataset.i]); } };
      $('#status').textContent = '';
    } catch (err) {
      $('#status').innerHTML = `<span class="fejl">Søgning fejlede: ${html(err.message)}${navigator.onLine ? '' : ' – du er uden net'}</span>`;
    }
  });

  $('#her').onclick = () => {
    if (!navigator.geolocation) return;
    $('#status').textContent = 'Finder din position …';
    navigator.geolocation.getCurrentPosition(async p => {
      try {
        const r = await hentJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=16&accept-language=da&lat=${p.coords.latitude}&lon=${p.coords.longitude}`);
        r.lat = p.coords.latitude; r.lon = p.coords.longitude;
        r.name = r.address?.suburb || r.address?.neighbourhood || r.address?.city || r.address?.town || 'Her';
        vaelg(r);
      } catch { vaelg({ lat: p.coords.latitude, lon: p.coords.longitude, name: 'Her', address: {} }); }
    }, () => { $('#status').innerHTML = '<span class="fejl">Fik ikke lov til at se din position.</span>'; }, { enableHighAccuracy: true, timeout: 15000 });
  };

  $('#radius').onchange = () => {
    tilstand.radius = +$('#radius').value;
    lager.gem('radius', tilstand.radius);
    if (tilstand.sted) hentAlt();
  };

  async function vaelg(r) {
    const lat = +r.lat, lon = +r.lon;
    const a = r.address || {};
    let en = {};
    try {
      en = (await hentJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=10&accept-language=en&lat=${lat}&lon=${lon}`)).address || {};
    } catch {}
    tilstand.sted = {
      lat, lon, navn: r.name || a.city || a.town || r.display_name?.split(',')[0] || 'Stedet',
      by: en.city || en.town || en.village || en.municipality || a.city || a.town,
      region: en.state || en.region || en.county, regionDa: a.state || a.region, land: a.country || en.country,
      kode: (a.country_code || en.country_code || '').toUpperCase(),
      lokalBy: a.city || a.town || a.village
    };
    $('#soeg').value = '';
    hentAlt();
  }

  // ---------- Hent alt ----------
  async function hentAlt() {
    const s = tilstand.sted;
    const nr = ++tilstand.soegNr;
    visAntal = 60; vinType = 'Alle'; vinVis = 15;
    tilstand.filter = {};
    tilstand.data = { kultur: [], mad: [], hoteller: [], smag: [], oplevelser: [], vine: null, guide: null };
    tilstand.kilder = { OpenStreetMap: 'henter', Wikivoyage: 'henter', Wikipedia: 'henter', Vine: 'henter' };
    $('#stedNavn').textContent = s.navn;
    document.title = s.navn + ' – Rejseapp';
    tegn();
    let osm = [], wv = { poster: [], guide: {} };
    const faerdig = (navn, v) => { if (nr === tilstand.soegNr) { tilstand.kilder[navn] = v; tegnFletning(); } };
    const tegnFletning = () => {
      const d = tilstand.data;
      d.kultur = flet(osm.filter(x => x.kat === 'kultur'), wv.poster.filter(p => p.type === 'see'), s, 'kultur');
      d.mad = flet(osm.filter(x => x.kat === 'mad'), wv.poster.filter(p => p.type === 'eat' || p.type === 'drink'), s, 'mad');
      d.hoteller = flet(osm.filter(x => x.kat === 'hoteller'), wv.poster.filter(p => p.type === 'sleep'), s, 'hoteller');
      d.smag = osm.filter(x => x.kat === 'smag');
      d.oplevelser = wv.poster.filter(p => p.type === 'do').map(p => ({
        id: 'wvdo' + normNavn(p.navn), navn: p.navn, lat: p.lat, lon: p.lon, kat: 'oplevelser', type: p.afsnit || 'Oplevelse',
        tekst: p.tekst, web: p.url, adresse: p.adresse, tider: p.tider, pris: p.pris, anbefalet: true, farve: '#2a9d8f',
        afstand: p.lat != null ? afstand(s.lat, s.lon, p.lat, p.lon) : null
      }));
      d.guide = wv.guide;
      tegn();
    };

    hentOSM(s, tilstand.radius).then(r => { if (nr !== tilstand.soegNr) return; osm = r; faerdig('OpenStreetMap', 'ok'); })
      .catch(e => faerdig('OpenStreetMap', e.message));
    hentWikivoyage(s).then(r => { if (nr !== tilstand.soegNr) return; wv = r; faerdig('Wikivoyage', 'ok'); })
      .catch(e => { wv = { poster: [], guide: {} }; faerdig('Wikivoyage', e.message); });
    hentWikiGeo(s, tilstand.radius).then(titler => {
      if (nr !== tilstand.soegNr) return;
      // Steder med en Wikipedia-artikel i nærheden løftes op
      const set = new Set(titler.map(normNavn));
      osm.forEach(o => { if (o.kat === 'kultur' && set.has(normNavn(o.navn))) o.kendt = Math.max(o.kendt || 0, 2); });
      faerdig('Wikipedia', 'ok');
    }).catch(() => faerdig('Wikipedia', 'ok'));
    hentVine(s).then(v => { if (nr !== tilstand.soegNr) return; tilstand.data.vine = v; faerdig('Vine', 'ok'); })
      .catch(() => { tilstand.data.vine = { mangler: true, vine: [] }; faerdig('Vine', 'ok'); });
  }

  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  async function hentOSM(s, r) {
    const a = `(around:${r},${s.lat},${s.lon})`;
    const q = `[out:json][timeout:40];(
      nwr${a}["tourism"~"^(museum|gallery|attraction|viewpoint|hotel|guest_house|hostel|motel|apartment)$"]["name"];
      nwr${a}["amenity"~"^(theatre|arts_centre|cinema|concert_hall|music_venue|library|restaurant|cafe|bar|pub|biergarten|wine_bar)$"]["name"];
      nwr${a}["historic"~"^(castle|palace|monument|memorial|ruins|archaeological_site|church)$"]["name"];
      nwr${a}["amenity"="place_of_worship"]["name"]["wikipedia"];
      nwr${a}["shop"~"^(wine|alcohol|cheese|deli|pastry|chocolate|beverages)$"]["name"];
      nwr${a}["craft"~"^(winery|brewery)$"]["name"];
    );out center tags 5000;`;
    let sidste;
    for (const url of OVERPASS) {
      try {
        const j = await hentJSON(url + '?data=' + enc(q), {}, 60000);
        return (j.elements || []).map(e => osmTilSted(e, s)).filter(Boolean);
      } catch (e) { sidste = e; }
    }
    throw sidste || new Error('ingen svar');
  }

  async function hentWikiGeo(s, r) {
    const j = await hentJSON(`https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${s.lat}|${s.lon}&gsradius=${Math.min(10000, r)}&gslimit=100&format=json&origin=*`, {}, 15000);
    return (j.query?.geosearch || []).map(x => x.title);
  }

  async function wvTekst(titel) {
    const j = await hentJSON(`https://en.wikivoyage.org/w/api.php?action=parse&page=${enc(titel)}&prop=wikitext&redirects=1&formatversion=2&format=json&origin=*`, {}, 25000);
    if (j.error) return null;
    return { titel: j.parse.title, tekst: j.parse.wikitext };
  }

  async function hentWikivoyage(s) {
    // Find artiklen: by → lokalt navn → nærmeste artikel med koordinater
    let side = null;
    for (const t of [s.by, s.lokalBy, s.navn].filter(Boolean)) {
      side = await wvTekst(t).catch(() => null);
      if (side && !/^#REDIRECT/i.test(side.tekst) && !/\{\{disamb/i.test(side.tekst)) break;
      side = null;
    }
    if (!side) {
      const g = await hentJSON(`https://en.wikivoyage.org/w/api.php?action=query&list=geosearch&gscoord=${s.lat}|${s.lon}&gsradius=10000&gslimit=5&format=json&origin=*`, {}, 15000).catch(() => null);
      const t = g?.query?.geosearch?.[0]?.title;
      if (t) side = await wvTekst(t).catch(() => null);
    }
    if (!side) return { poster: [], guide: {} };
    let poster = wvPoster(side.tekst, side.titel);
    const bydele = wvBydele(side.tekst);
    // Bydelsartikler (op til 10) – her står de fleste opslag i store byer
    const titler = bydele.map(b => b.titel).filter(t => t && t.includes('/')).slice(0, 10);
    for (let i = 0; i < titler.length; i += 3) {
      const sider = await Promise.all(titler.slice(i, i + 3).map(t => wvTekst(t).catch(() => null)));
      sider.forEach(x => { if (x) poster = poster.concat(wvPoster(x.tekst, x.titel)); });
    }
    return {
      poster,
      guide: {
        titel: side.titel, url: 'https://en.m.wikivoyage.org/wiki/' + enc(side.titel.replace(/ /g, '_')),
        intro: wvIntro(side.tekst), forstaa: wvAfsnit(side.tekst, 'Understand'), spis: wvAfsnit(side.tekst, 'Eat'),
        drik: wvAfsnit(side.tekst, 'Drink'), bydele
      }
    };
  }

  const vinCache = {};
  async function hentVine(s) {
    if (!s.kode) return { mangler: true, vine: [] };
    if (!vinCache[s.kode]) {
      const r = await fetch(`vin/${s.kode}.json`);
      if (!r.ok) return { mangler: true, vine: [] };
      vinCache[s.kode] = (await r.json()).vine;
    }
    return findVine(vinCache[s.kode], [s.region, s.by, s.lokalBy, s.navn]);
  }

  // ---------- Gem til brug uden net ----------
  function gemRejse() {
    const s = tilstand.sted;
    if (!s) return;
    const noegle = 'gemt:' + s.navn + ':' + s.lat.toFixed(3);
    const ok = lager.gem(noegle, { noegle, sted: s, radius: tilstand.radius, data: tilstand.data, tid: Date.now() });
    alert(ok ? `${s.navn} er gemt og kan åbnes uden net fra forsiden.` : 'Der er ikke plads på telefonen – slet en gammel gemt by først.');
  }
  function aabnGemt(noegle) {
    const g = lager.hent(noegle, null);
    if (!g) return;
    tilstand.sted = g.sted;
    tilstand.radius = g.radius;
    tilstand.data = g.data;
    tilstand.kilder = {};
    $('#stedNavn').textContent = g.sted.navn + ' (gemt)';
    tegn();
  }

  // ---------- Indstillinger ----------
  $('#indst').onclick = () => {
    const i = lager.hent('indst', {});
    $('#iEmail').value = i.email || '';
    $('#iAI').value = i.ai || '';
    const d = $('#indstDialog');
    if (!d.querySelector('#gemBy')) {
      const p = document.createElement('p');
      p.innerHTML = '<button type="button" class="knap" id="gemBy">Gem denne by til brug uden net</button>';
      d.querySelector('form').insertBefore(p, d.querySelector('menu'));
      p.querySelector('#gemBy').onclick = () => { gemRejse(); };
    }
    d.showModal();
  };
  $('#indstDialog').addEventListener('close', () => {
    lager.gem('indst', { email: $('#iEmail').value.trim(), ai: $('#iAI').value.trim() });
  });

  // ---------- Start ----------
  tilstand.radius = lager.hent('radius', 1500);
  $('#radius').value = String(tilstand.radius);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  tegn();
})();

// Optional "students must be near the lecturer" check. Student positions are checked and never stored.

const ALLOWANCE = 100; // metres of GPS uncertainty we forgive (indoor readings drift)
const WORST_ACCURACY = 500; // a vaguer reading than this cannot prove anything

const isNum = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isPoint = (p) => !!p && isNum(p.lat, -90, 90) && isNum(p.lng, -180, 180);

// Lecturer's setting: { lat, lng, radius } in metres, or nothing.
export function parseGeo(value) {
  if (value == null) return { geo: null };
  if (!isPoint(value)) return { error: 'The classroom location is not valid. Set it again.' };
  if (!Number.isInteger(value.radius) || !isNum(value.radius, 30, 2000)) {
    return { error: 'The range must be a whole number from 30 to 2000 metres.' };
  }
  return { geo: { lat: value.lat, lng: value.lng, radius: value.radius } };
}

export function metresBetween(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

// Returns an error message for the student, or null if they are close enough.
export function checkLocation(geo, here) {
  if (!isPoint(here) || !isNum(here.accuracy, 0, 1e7)) return 'This quiz needs your location. Allow it and try again.';
  if (here.accuracy > WORST_ACCURACY) {
    return 'Your location is not precise enough. Turn on precise location (GPS), move near a window and try again.';
  }
  const distance = metresBetween(geo, here);
  if (distance - Math.min(here.accuracy, ALLOWANCE) <= geo.radius) return null;
  const shown = distance < 1000 ? `${Math.round(distance / 10) * 10} m` : `${(distance / 1000).toFixed(1)} km`;
  return `You are out of range: about ${shown} from the class. Move closer and try again.`;
}

// Phone/laptop location, and the lecturer's location setting. Uses h() and api().
function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot share location. Open the link in Chrome or Safari.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1
        ? 'Location is blocked. Allow location for this site in your browser settings, then try again.'
        : 'Could not get your location. Turn on location (GPS) and try again.')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
}

// value: { lat, lng, radius } or null. onChange is called with the new value.
function locationPicker(value, onChange) {
  const box = h('div', { class: 'stack' });
  let geo = value;
  let radius = geo ? geo.radius : 100;
  let note = '';
  const draw = () => {
    const range = h('input', {
      type: 'number', min: '30', max: '2000', step: '10', value: radius,
      oninput: () => { radius = Number(range.value); if (geo) { geo = { ...geo, radius }; onChange(geo); } },
    });
    const set = h('button', {
      onclick: async () => {
        set.disabled = true;
        set.textContent = 'Finding you…';
        try {
          const p = await getPosition();
          geo = { lat: p.lat, lng: p.lng, radius };
          note = `Accurate to about ${Math.round(p.accuracy)} m.` +
            (p.accuracy > 100 ? ' That is rough. Set it from a phone in the classroom instead.' : '');
          onChange(geo);
        } catch (e) { note = e.message; }
        draw();
      },
    }, geo ? 'Update to where I am now' : 'Use my current location');
    box.replaceChildren(...[
      h('div', { class: 'muted' }, geo
        ? 'On. Students must be within range of the saved spot to start.'
        : 'Off. Press the button while you are in the classroom.'),
      h('label', { class: 'field' }, 'Range (metres)', range),
      set,
      note && h('div', { class: 'muted', role: 'status' }, note),
      geo && h('button', { class: 'small', onclick: () => { geo = null; note = ''; onChange(null); draw(); } }, 'Turn location check off'),
    ].filter(Boolean));
  };
  draw();
  return box;
}

function createLocation({ id, key }) {
  const box = h('div', { class: 'stack' });
  const path = `/api/quizzes/${id}/location?key=${key}`;
  async function load() {
    let geo;
    try { ({ geo } = await api(path)); } catch (e) { box.replaceChildren(h('p', { class: 'err' }, e.message)); return; }
    const message = h('div', { role: 'status' });
    const picker = locationPicker(geo, (v) => { geo = v; message.className = 'muted'; message.textContent = 'Not saved yet.'; });
    const save = h('button', {
      class: 'primary',
      onclick: async () => {
        try {
          await api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ geo }) });
          message.className = 'ok';
          message.textContent = geo ? 'Saved. The location check is on.' : 'Saved. The location check is off.';
        } catch (e) { message.className = 'err'; message.textContent = e.message; }
      },
    }, 'Save location setting');
    box.replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Location check'), picker, save, message));
  }
  return { box, load };
}

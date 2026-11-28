/* BOOK TASK: ícones do visual aprovado (artifacts/icones/icones.svg), grade 24 px e traço 1,75.
   SVG montado no navegador, sem HTML nem script embutido (respeita a CSP). */
window.BookIcons = (() => {
  const shapes = {
    home: [
      'M3.5 10.6 12 3.8l8.5 6.8',
      'M5.5 9.2V19a1.5 1.5 0 0 0 1.5 1.5h3v-5.25a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5.25h3a1.5 1.5 0 0 0 1.5-1.5V9.2',
    ],
    inbox: [
      'M3.5 13.2h4.6l1.6 2.6h4.6l1.6-2.6h4.6',
      'M6.4 4.5h11.2a1.5 1.5 0 0 1 1.4 1l1.5 6.9v5.6a1.5 1.5 0 0 1-1.5 1.5H4.9A1.5 1.5 0 0 1 3.4 18v-5.6l1.6-6.9a1.5 1.5 0 0 1 1.4-1Z',
    ],
    message: [
      'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9.2L4 20.5Z',
      'M8.5 9.5h7M8.5 13h4.5',
    ],
    chat: ['M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9.2L4 20.5Z'],
    star: ['m12 3.8 2.5 5.1 5.6.8-4 3.9 1 5.6-5.1-2.6-5 2.6 1-5.6-4.1-3.9 5.6-.8Z'],
    kanban: [
      ['rect', { x: '3.5', y: '3.5', width: '17', height: '17', rx: '2.5' }],
      'M9.2 3.5v17M14.8 3.5v17',
      ['path', { d: 'M5.9 7.2h1M11.5 7.2h1M17.1 7.2h1', 'stroke-width': '2.4' }],
    ],
    check: [
      ['rect', { x: '5', y: '4.8', width: '14', height: '16', rx: '2' }],
      'M9.2 4.8V3.9a1 1 0 0 1 1-1h3.6a1 1 0 0 1 1 1v.9',
      'm9 13.1 2.1 2.1 3.9-4.3',
    ],
    break: [
      'M6.3 3.5h11.4l-1.3 15.2a2 2 0 0 1-2 1.8H9.6a2 2 0 0 1-2-1.8Z',
      'm12.6 3.5-1.7 4.6 2.6 2.6-1.6 4.1',
    ],
    building: [
      'M5 20.5V5a1.5 1.5 0 0 1 1.5-1.5h6.5A1.5 1.5 0 0 1 14.5 5v15.5',
      'M14.5 9.5h3.5A1.5 1.5 0 0 1 19.5 11v9.5',
      'M3.2 20.5h17.6M8.2 7.5h3M8.2 11h3M8.2 14.5h3M17 13.5v.01M17 16.8v.01',
    ],
    key: [
      'M3.5 10.6 12 3.8l8.5 6.8',
      'M5.5 9.2V19a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9.2',
      'M12 11.5v6M9 14.5h6',
    ],
    box: [
      'M12 3.2 19.8 7.3v9.4L12 20.8l-7.8-4.1V7.3Z',
      'm4.4 7.4 7.6 4 7.6-4M12 11.4v9.3',
      'm8.1 5.2 7.8 4.1',
    ],
    wallet: [
      'M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3',
      'M4 7.5v10A2.5 2.5 0 0 0 6.5 20h12a1.5 1.5 0 0 0 1.5-1.5V10a1.5 1.5 0 0 0-1.5-1.5H6.5A2.5 2.5 0 0 1 4 7.5Z',
      ['path', { d: 'M16 14.2h.01', 'stroke-width': '2.6' }],
    ],
    award: [
      ['circle', { cx: '12', cy: '9', r: '5.5' }],
      'm8.6 13.4-1.3 7.1 4.7-2.6 4.7 2.6-1.3-7.1',
    ],
    users: [
      ['circle', { cx: '9', cy: '8.2', r: '3.7' }],
      'M2.8 20a6.2 6.2 0 0 1 12.4 0',
      'M15.6 4.8a3.7 3.7 0 0 1 0 6.9M18 14.3a6.2 6.2 0 0 1 3.2 5.7',
    ],
    help: [
      ['circle', { cx: '12', cy: '12', r: '8.5' }],
      'M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.7',
      ['path', { d: 'M12 17.2v.01', 'stroke-width': '2.4' }],
    ],
    drive: [
      ['rect', { x: '3.5', y: '13', width: '17', height: '6.5', rx: '2' }],
      'M5.2 13 7.4 5.6A1.5 1.5 0 0 1 8.8 4.5h6.4a1.5 1.5 0 0 1 1.4 1.1l2.2 7.4',
      ['path', { d: 'M16.5 16.3h.01', 'stroke-width': '2.6' }],
    ],
    search: [['circle', { cx: '10.8', cy: '10.8', r: '6.3' }], 'm15.4 15.4 4.6 4.6'],
    more: [['path', { d: 'M5.5 12h.01M12 12h.01M18.5 12h.01', 'stroke-width': '2.8' }]],
    moon: ['M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z'],
    sun: [
      ['circle', { cx: '12', cy: '12', r: '4' }],
      'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4',
    ],
    logout: ['M14 4.5h3.5A1.5 1.5 0 0 1 19 6v12a1.5 1.5 0 0 1-1.5 1.5H14', 'M10 8 6 12l4 4M6 12h9'],
    bell: ['M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15Z', 'M10 21h4'],
    x: ['M6.5 6.5l11 11M17.5 6.5l-11 11'],
    lock: [
      ['rect', { x: '5', y: '10.5', width: '14', height: '10', rx: '2' }],
      'M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3',
    ],
    doc: [
      'M6.5 3.5h7.5l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-10.5A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5Z',
      'M13.5 3.5V8.5h5M8.5 13h7M8.5 16.5h5',
    ],
    plus: ['M12 5v14M5 12h14'],
    filter: ['M4 6.5h16M7 12h10M10 17.5h4'],
    cal: [
      ['rect', { x: '3.5', y: '5', width: '17', height: '15.5', rx: '2.5' }],
      'M3.5 10h17M8 3v4M16 3v4',
    ],
    clip: [
      'm19.2 11.4-7.4 7.4a4.6 4.6 0 0 1-6.5-6.5l7.6-7.6a3.1 3.1 0 0 1 4.4 4.4l-7.4 7.4a1.5 1.5 0 0 1-2.2-2.2l6.8-6.8',
    ],
    // Chat (etapa 4): mesmos desenhos do protótipo (artifacts/sistema).
    send: ['M4.5 11.6 19.5 4.5l-5.3 15-3-6.1Z', 'm11.2 13.4 8.3-8.9'],
    chev: ['m10 7 5 5-5 5'],
    reply: ['M10 7 5 12l5 5', 'M5.5 12H14a5.5 5.5 0 0 1 5.5 5.5V19'],
    edit: ['M14.5 5.5l4 4L9 19H5v-4Z', 'm12.5 7.5 4 4'],
    trash: [
      'M4.5 7h15M10 4h4M6.5 7l.9 12a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4L17.5 7',
      'M10.2 11v5.5M13.8 11v5.5',
    ],
    checks: ['m3 12.5 3.8 3.8L14 9M10.5 15.6l.7.7L21 7.5'],
    ok: ['m5 12.6 4.4 4.4L19 7.4'],
    dotsV: [['path', { d: 'M12 5.5h.01M12 12h.01M12 18.5h.01', 'stroke-width': '2.8' }]],
    panel: [
      ['rect', { x: '3.5', y: '4.5', width: '17', height: '15', rx: '2.5' }],
      'M9.5 4.5v15',
      'm15.5 10-2 2 2 2',
    ],
    clock: [['circle', { cx: '12', cy: '12', r: '8.5' }], 'M12 7.5V12l3 2'],
    filter: ['M4 6.5h16M7 12h10M10 17.5h4'],
    // Chat, parte 2: anexos, áudio e câmera (mesmos traços de artifacts/icones/icones.svg).
    image: [
      ['rect', { x: '3.5', y: '4.5', width: '17', height: '15', rx: '2' }],
      ['circle', { cx: '9', cy: '9.5', r: '1.6' }],
      'm20.5 15.5-4.5-4.5-8.5 8.5',
    ],
    play: ['M8 5.5v13l10.5-6.5Z'],
    pause: ['M8.5 5.5v13M15.5 5.5v13'],
    mic: [
      ['rect', { x: '9', y: '3.5', width: '6', height: '11', rx: '3' }],
      'M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5',
    ],
    sheet: [
      ['rect', { x: '4', y: '4', width: '16', height: '16', rx: '2' }],
      'M4 9.5h16M4 15h16M10 9.5V20',
    ],
    cam: [
      'M3.5 8.8a1.8 1.8 0 0 1 1.8-1.8h2.1l1.5-2.5h6.2L16.6 7h2.1a1.8 1.8 0 0 1 1.8 1.8v9.4a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8Z',
      ['circle', { cx: '12', cy: '13.2', r: '3.4' }],
    ],
  };
  const ns = 'http://www.w3.org/2000/svg';
  function svg(name, className = 'book-icon') {
    const node = document.createElementNS(ns, 'svg');
    node.setAttribute('viewBox', '0 0 24 24');
    node.setAttribute('aria-hidden', 'true');
    node.setAttribute('focusable', 'false');
    node.setAttribute('class', className);
    node.dataset.icon = name;
    for (const shape of shapes[name] || shapes.doc) {
      const [tag, attrs] = typeof shape === 'string' ? ['path', { d: shape }] : shape;
      const child = document.createElementNS(ns, tag);
      for (const [key, value] of Object.entries(attrs)) child.setAttribute(key, value);
      node.append(child);
    }
    return node;
  }
  return { svg, has: (name) => name in shapes };
})();

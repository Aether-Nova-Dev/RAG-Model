const SVG = 'http://www.w3.org/2000/svg'

function draw(name: string, attributes: Record<string, string>, children: SVGElement[] = []): SVGElement {
  const element = document.createElementNS(SVG, name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
  element.append(...children)
  return element
}

/**
 * The Aether Link symbol, the same drawing as in the web app. It is part of the button and not a
 * picture file, so it can never be missing, also not on a page that was open during an update.
 */
export default function createLogo(): SVGElement {
  return draw('svg', {class: 'content_pill_logo', viewBox: '0 0 512 512', 'aria-hidden': 'true', focusable: 'false'}, [
    draw('rect', {class: 'logo_tile', width: '512', height: '512', rx: '150'}),
    draw('g', {transform: 'translate(76 76)', fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'}, [
      draw('path', {
        class: 'logo_outline',
        'stroke-width': '24',
        pathLength: '1',
        d: 'M180 24 L42 292 Q36 306 52 306 H106 L180 161 L254 306 H308 Q324 306 318 292 L180 24Z',
      }),
      draw('path', {class: 'logo_branch', 'stroke-width': '18', d: 'M180 161 V274 M180 210 L112 244 M180 210 L248 244'}),
      draw('circle', {class: 'logo_apex', cx: '180', cy: '145', r: '20', 'stroke-width': '14'}),
      draw('circle', {class: 'logo_dot', cx: '112', cy: '244', r: '15'}),
      draw('circle', {class: 'logo_dot', cx: '248', cy: '244', r: '15'}),
      draw('circle', {class: 'logo_dot', cx: '180', cy: '274', r: '15'}),
    ]),
  ])
}

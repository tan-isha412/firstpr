// Where an element is, measured from the top left corner of a container
export function rectIn(el, container)
{
    const r = el.getBoundingClientRect(), c = container.getBoundingClientRect();
    const left = r.left - c.left, top = r.top - c.top;
    return { left, top, right: left + r.width, bottom: top + r.height, width: r.width, height: r.height, x: left + r.width / 2, y: top + r.height / 2 };
}

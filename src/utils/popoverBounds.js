/**
 * The box a floating panel has to stay in, measured for `placePopover`.
 *
 * The page's visible box, not the window: innerWidth counts the scrollbar, so a
 * wide panel at the right edge slid under it. And the page container's right
 * edge, because on a wide window the container is a centered column and the
 * window's edge is well outside it.
 *
 * @returns {{width:number, height:number, containerRight:(number|undefined)}}
 *          containerRight is undefined where there is no page container — a pop-out.
 */
export function popoverBounds() {
    const { clientWidth, clientHeight } = document.documentElement;
    const container = document.querySelector('main.page-container');
    return {
        width: clientWidth,
        height: clientHeight,
        containerRight: container
            ? container.getBoundingClientRect().right - parseFloat(getComputedStyle(container).paddingRight)
            : undefined,
    };
}

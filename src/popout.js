// Opens the current extension page in a larger, centred popup window.

/** Pure: window size for a screen, between 1200x700 and 1800x1000 and at most 85% x 80% of it. */
export function popoutSize(screenWidth, screenHeight) {
    return {
        width: Math.round(Math.min(Math.max(1200, screenWidth * 0.85), 1800)),
        height: Math.round(Math.min(Math.max(700, screenHeight * 0.8), 1000)),
    };
}

const centred = (size, screenW, screenH) => ({
    ...size,
    left: Math.round((screenW - size.width) / 2),
    top: Math.round((screenH - size.height) / 2),
});

export function openPopout() {
    const url = window.location.href;
    const size = popoutSize(window.screen.availWidth, window.screen.availHeight);

    if (!globalThis.chrome?.windows?.create) {
        const { width, height, left, top } = centred(size, window.screen.availWidth, window.screen.availHeight);
        window.open(url, '_blank', `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`);
        return;
    }
    if (chrome.system?.display) {
        // Centre on the primary display, which can differ from the one this page is on.
        chrome.system.display.getInfo((displays) => {
            const primary = displays.find(d => d.isPrimary) || displays[0];
            chrome.windows.create({ url, type: 'popup', ...centred(size, primary.bounds.width, primary.bounds.height) });
        });
        return;
    }
    chrome.windows.create({ url, type: 'popup', ...centred(size, window.screen.availWidth, window.screen.availHeight) });
}

const canvas = document.getElementById("cosmos");
const context = canvas.getContext("2d", { alpha: true });
const panels = Array.from(document.querySelectorAll(".panel"));
const thinkButton = document.querySelector(".think-button");
const brandLink = document.querySelector(".brand");
const originDot = document.querySelector(".origin-dot");
const hero = document.querySelector(".hero");
const heroCopy = document.querySelector(".hero-copy");
const periodAnchor = document.querySelector(".period-anchor");
const finalPanel = panels[panels.length - 1];
const finalTitle = finalPanel ? finalPanel.querySelector("h2") : null;

const panelMeta = panels.map((panel, index) => ({
    el: panel,
    index,
    visual: panel.dataset.visual || "",
    isFinal: panel.classList.contains("final-panel"),
    cells: panel.dataset.visual === "gather" ? Array.from(panel.querySelectorAll(".cell-visual span")) : null,
    top: 0,
    height: 0,
    visible: false,
    progress: 0
}));

let width = 0;
let height = 0;
let maxScroll = 1;
let deviceScale = 1;
let currentScrollY = window.scrollY;
let scrollProgress = 0;
let targetScrollProgress = 0;
let time = 0;
let points = [];
let bgGradient = null;
let rafId = null;

let settledIndex = 0;
let settledAt = 0;
let isScrollSettled = true;
let scrollSettleTimer = null;

let introStarted = false;
let introStartedAt = 0;
let introProgress = 0;
let lastScrollY = window.scrollY;

// Cached layout metrics (never queried inside requestAnimationFrame)
let periodTarget = { x: 0, docY: 0, size: 16 };
let returnMetrics = { titleCenterX: 0, titleDocY: 0, buttonBaseY: 0 };
let isMobileReturn = false;

// Custom snap-safe smooth scroll state
let autoScroll = null;

const paletteRgb = [
    "120, 213, 215",
    "224, 189, 98",
    "217, 134, 159",
    "140, 207, 138",
    "246, 241, 232"
];

const cellOffsets = [
    [-210, -160],
    [-78, -210],
    [180, -145],
    [-185, -38],
    [24, -70],
    [230, -18],
    [-220, 150],
    [-92, 220],
    [92, 184],
    [210, 140],
    [-42, 74],
    [64, 48]
];

function measureLayout() {
    width = window.innerWidth;
    height = window.innerHeight;
    currentScrollY = window.scrollY;
    maxScroll = Math.max(1, document.documentElement.scrollHeight - height);
    isMobileReturn = window.matchMedia("(pointer: coarse), (hover: none)").matches;

    panelMeta.forEach((meta) => {
        meta.top = meta.el.offsetTop;
        meta.height = meta.el.offsetHeight;
    });

    // Temporarily clear transforms on hero & heroCopy to measure exact rest position of the period
    const prevHeroTransform = hero.style.transform;
    const prevCopyTransform = heroCopy.style.transform;
    hero.style.transform = "none";
    heroCopy.style.transform = "none";

    if (periodAnchor) {
        const rect = periodAnchor.getBoundingClientRect();
        const fontSize = parseFloat(window.getComputedStyle(periodAnchor).fontSize) || 96;
        periodTarget = {
            x: rect.left + rect.width / 2,
            docY: rect.top + rect.height / 2 + currentScrollY,
            size: Math.max(12, fontSize * 0.18)
        };
    }

    hero.style.transform = prevHeroTransform;
    heroCopy.style.transform = prevCopyTransform;

    if (finalTitle) {
        const prevTitleTransform = finalTitle.style.transform;
        finalTitle.style.transform = "none";
        const titleRect = finalTitle.getBoundingClientRect();
        finalTitle.style.transform = prevTitleTransform;

        const buttonStyle = window.getComputedStyle(thinkButton);
        const buttonBottom = parseFloat(buttonStyle.bottom) || 24;
        returnMetrics = {
            titleCenterX: titleRect.left + titleRect.width / 2,
            titleDocY: titleRect.top + titleRect.height / 2 + currentScrollY,
            buttonBaseY: height - buttonBottom - thinkButton.offsetHeight / 2
        };
    }
}

function resize() {
    deviceScale = Math.min(window.devicePixelRatio || 1, 1.5);
    measureLayout();

    canvas.width = Math.floor(width * deviceScale);
    canvas.height = Math.floor(height * deviceScale);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    context.setTransform(deviceScale, 0, 0, deviceScale, 0, 0);

    bgGradient = context.createRadialGradient(
        width * 0.5,
        height * 0.5,
        20,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.78
    );
    bgGradient.addColorStop(0, "rgba(120, 213, 215, 0.115)");
    bgGradient.addColorStop(0.35, "rgba(224, 189, 98, 0.055)");
    bgGradient.addColorStop(0.7, "rgba(217, 134, 159, 0.04)");
    bgGradient.addColorStop(1, "rgba(9, 10, 13, 0)");

    createPoints();
    targetScrollProgress = currentScrollY / maxScroll;
}

function createPoints() {
    const count = Math.round(Math.min(140, Math.max(75, width / 10)));
    const scaleRadius = Math.min(width, height) / count;

    points = Array.from({ length: count }, (_, index) => ({
        turn: index * 0.34,
        radius: 18 + index * scaleRadius * 0.88,
        size: 1 + Math.random() * 2.1,
        speed: 0.06 + Math.random() * 0.18,
        rgb: paletteRgb[index % paletteRgb.length],
        phase: Math.random() * Math.PI * 2
    }));
}

function getCurrentPanelIndex() {
    let closestIndex = 0;
    let closestDistance = Infinity;

    for (let i = 0; i < panelMeta.length; i += 1) {
        const distance = Math.abs(panelMeta[i].top - currentScrollY);
        if (distance < closestDistance) {
            closestDistance = distance;
            closestIndex = i;
        }
    }

    return closestIndex;
}

function updateScroll() {
    currentScrollY = window.scrollY;
    targetScrollProgress = currentScrollY / maxScroll;

    if (!introStarted && Math.abs(currentScrollY - lastScrollY) > 2) {
        startIntro();
    }
    lastScrollY = currentScrollY;

    if (autoScroll) return;

    isScrollSettled = false;
    window.clearTimeout(scrollSettleTimer);
    scrollSettleTimer = window.setTimeout(() => markSettled(false), 140);
}

function markSettled(fromThink) {
    const nextIndex = getCurrentPanelIndex();
    if (nextIndex !== settledIndex || !isScrollSettled) {
        settledIndex = nextIndex;
        settledAt = fromThink ? performance.now() : performance.now() - 2000;
    }
    isScrollSettled = true;
}

function startIntro() {
    if (introStarted) return;
    introStarted = true;
    introStartedAt = performance.now();
}

function cancelAutoScroll() {
    if (!autoScroll) return;
    autoScroll = null;
    document.documentElement.classList.remove("is-auto-scrolling");
}

function smoothScrollToPanel(index) {
    const meta = panelMeta[index];
    if (!meta) return;

    const startY = window.scrollY;
    const targetY = meta.top;
    const delta = targetY - startY;

    if (Math.abs(delta) < 2) {
        markSettled(true);
        return;
    }

    window.clearTimeout(scrollSettleTimer);
    isScrollSettled = false;
    document.documentElement.classList.add("is-auto-scrolling");

    const duration = Math.min(950, Math.max(580, Math.abs(delta) * 0.45));
    autoScroll = {
        startY,
        targetY,
        targetIndex: index,
        startTime: performance.now(),
        duration
    };
}

function stepAutoScroll(now) {
    if (!autoScroll) return;

    const elapsed = now - autoScroll.startTime;
    const t = clamp(elapsed / autoScroll.duration, 0, 1);
    const eased = easeInOutCubic(t);
    const nextY = autoScroll.startY + (autoScroll.targetY - autoScroll.startY) * eased;

    window.scrollTo(0, nextY);
    currentScrollY = nextY;
    targetScrollProgress = currentScrollY / maxScroll;

    if (t >= 1) {
        const landedIndex = autoScroll.targetIndex;
        autoScroll = null;
        document.documentElement.classList.remove("is-auto-scrolling");
        settledIndex = landedIndex;
        settledAt = now;
        isScrollSettled = true;
    }
}

function advanceThought() {
    if (!introStarted) {
        startIntro();
        return;
    }

    const baseIndex = autoScroll ? autoScroll.targetIndex : getCurrentPanelIndex();
    const nextIndex = baseIndex >= panelMeta.length - 1 ? 0 : baseIndex + 1;
    smoothScrollToPanel(nextIndex);
}

function updateIntro() {
    if (introStarted && introProgress < 1) {
        introProgress = smoothStep(clamp((time - introStartedAt) / 1700, 0, 1));
    }

    const heroBottom = panelMeta[0].top + panelMeta[0].height - currentScrollY;
    const isHeroOnScreen = heroBottom > 0;

    if (!isHeroOnScreen) {
        originDot.style.setProperty("--origin-opacity", "0");
        return;
    }

    const centerX = width * 0.5;
    const centerY = height * 0.5;
    const targetScreenY = periodTarget.docY - currentScrollY;
    const startSize = Math.min(Math.max(width * 0.18, 150), 260);
    const currentX = centerX + (periodTarget.x - centerX) * introProgress;
    const currentY = centerY + (targetScreenY - centerY) * introProgress;
    const currentSize = startSize + (periodTarget.size - startSize) * introProgress;
    const scale = (currentSize / 240) * (1 - introProgress * 0.08);
    const copyProgress = smoothStep(clamp((introProgress - 0.34) / 0.66, 0, 1));

    originDot.style.setProperty("--origin-x", `${currentX.toFixed(1)}px`);
    originDot.style.setProperty("--origin-y", `${currentY.toFixed(1)}px`);
    originDot.style.setProperty("--origin-scale", scale.toFixed(4));
    originDot.style.setProperty("--origin-opacity", "1");

    heroCopy.style.setProperty("--intro-copy-opacity", copyProgress.toFixed(3));
    heroCopy.style.setProperty("--intro-copy-y", `${((1 - copyProgress) * 18).toFixed(1)}px`);
}

function updateReturnButton(currentIndex, progress) {
    const isAtReturn = finalPanel && currentIndex === panelMeta.length - 1 && isScrollSettled;
    thinkButton.classList.toggle("is-at-return", isAtReturn);

    if (!isAtReturn || !finalTitle) {
        thinkButton.style.setProperty("--return-button-x", "0px");
        thinkButton.style.setProperty("--return-button-y", "0px");
        thinkButton.style.setProperty("--return-button-scale", "1");
        thinkButton.style.setProperty("--think-opacity", "1");
        finalPanel.style.setProperty("--return-h2-opacity", "0");
        finalPanel.style.setProperty("--return-h2-y", "18px");
        finalPanel.style.setProperty("--return-h2-scale", "0.88");
        finalPanel.style.setProperty("--return-detail-opacity", "0");
        finalPanel.style.setProperty("--return-detail-y", "18px");
        return;
    }

    const labelProgress = smoothStep(clamp(progress / 0.72, 0, 1));
    const detailProgress = smoothStep(clamp((progress - 0.52) / 0.48, 0, 1));

    if (isMobileReturn) {
        thinkButton.style.setProperty("--return-button-x", "0px");
        thinkButton.style.setProperty("--return-button-y", "0px");
        thinkButton.style.setProperty("--return-button-scale", "1");
        thinkButton.style.setProperty("--think-opacity", (1 - labelProgress).toFixed(3));
    } else {
        const targetX = returnMetrics.titleCenterX - width * 0.5;
        const targetY = (returnMetrics.titleDocY - currentScrollY) - returnMetrics.buttonBaseY;
        const riseProgress = smoothStep(clamp(progress / 0.58, 0, 1));
        const buttonFade = 1 - smoothStep(clamp((progress - 0.18) / 0.4, 0, 1));

        thinkButton.style.setProperty("--return-button-x", `${(targetX * riseProgress).toFixed(1)}px`);
        thinkButton.style.setProperty("--return-button-y", `${(targetY * riseProgress).toFixed(1)}px`);
        thinkButton.style.setProperty("--return-button-scale", (1 + riseProgress * 0.6).toFixed(3));
        thinkButton.style.setProperty("--think-opacity", buttonFade.toFixed(3));
    }

    // Crisp real H2 fades/scales into place cleanly on both desktop and mobile
    const h2Progress = smoothStep(clamp((progress - 0.12) / 0.6, 0, 1));
    finalPanel.style.setProperty("--return-h2-opacity", h2Progress.toFixed(3));
    finalPanel.style.setProperty("--return-h2-y", `${((1 - h2Progress) * 20).toFixed(1)}px`);
    finalPanel.style.setProperty("--return-h2-scale", (0.84 + h2Progress * 0.16).toFixed(3));
    finalPanel.style.setProperty("--return-detail-opacity", detailProgress.toFixed(3));
    finalPanel.style.setProperty("--return-detail-y", `${((1 - detailProgress) * 18).toFixed(1)}px`);
}

function updateScenes() {
    const currentIndex = getCurrentPanelIndex();
    const settledElapsed = isScrollSettled ? Math.max(0, time - settledAt - 120) : 0;
    const settledProgress = smoothStep(clamp(settledElapsed / 2000, 0, 1));
    const shortSide = Math.min(width, height);
    const visualDistanceLimit = shortSide < 700 ? shortSide * 0.28 : 190;
    const orbitDistanceLimit = shortSide < 700 ? shortSide * 0.29 : 188;
    const cellSpreadScale = Math.min(1, shortSide / 760);

    updateIntro();
    updateReturnButton(currentIndex, isScrollSettled && currentIndex === panelMeta.length - 1 ? settledProgress : 0);

    for (let i = 0; i < panelMeta.length; i += 1) {
        const meta = panelMeta[i];
        const top = meta.top - currentScrollY;
        const rawDistance = top / height;
        const isVisible = Math.abs(rawDistance) < 1.35;

        if (isVisible !== meta.visible) {
            meta.visible = isVisible;
            meta.el.classList.toggle("is-visible", isVisible);
        }

        if (!isVisible) continue;

        const distance = clamp(rawDistance, -1, 1);
        const active = 1 - Math.min(1, Math.abs(distance));
        const easedActive = smoothStep(active);

        // Smoothly approach target progress so pressing Think never causes a jarring 1 -> 0 snap
        const targetProgress = isScrollSettled
            ? (i === settledIndex ? settledProgress : 0)
            : easedActive;
        meta.progress += (targetProgress - meta.progress) * 0.18;
        const transition = meta.progress;

        const style = meta.el.style;

        if (!meta.isFinal) {
            const angle = distance * Math.PI * 0.92 + i * 0.36;
            const radius = Math.abs(distance) * shortSide * 0.22;
            const x = Math.sin(angle) * radius;
            const y = distance * height * 0.08 + Math.cos(angle) * radius * 0.32;
            const rotate = distance * -34;
            const scale = 0.78 + easedActive * 0.22;
            const opacity = 0.14 + easedActive * 0.86;

            style.setProperty("--panel-opacity", opacity.toFixed(3));
            style.setProperty("--panel-x", `${x.toFixed(1)}px`);
            style.setProperty("--panel-y", `${y.toFixed(1)}px`);
            style.setProperty("--panel-rotate", `${rotate.toFixed(2)}deg`);
            style.setProperty("--panel-scale", scale.toFixed(3));
        }

        style.setProperty("--visual-opacity", (0.45 + transition * 0.55).toFixed(3));

        switch (meta.visual) {
            case "orbit": {
                const orbitRadius = Math.min(92 + transition * 96, orbitDistanceLimit);
                const orbitAngle = transition * 330 + time * 0.018;
                style.setProperty("--visual-rotate", `${(transition * 42).toFixed(2)}deg`);
                style.setProperty("--visual-scale", (0.78 + transition * 0.28).toFixed(3));
                style.setProperty("--orbit-angle", `${orbitAngle.toFixed(2)}deg`);
                style.setProperty("--orbit-angle-b", `${(-orbitAngle + 160).toFixed(2)}deg`);
                style.setProperty("--orbit-radius", `${orbitRadius.toFixed(1)}px`);
                style.setProperty("--orbit-radius-b", `${(orbitRadius * 0.72).toFixed(1)}px`);
                style.setProperty("--orbit-scale", (0.74 + transition * 0.28).toFixed(3));
                style.setProperty("--orbit-tilt", `${(transition * 64 - 18).toFixed(2)}deg`);
                style.setProperty("--orbit-core-scale", (0.7 + transition * 0.65).toFixed(3));
                break;
            }
            case "dual": {
                const dualDistance = Math.min(42 + (1 - transition) * 128, visualDistanceLimit);
                style.setProperty("--visual-rotate", `${(transition * 18).toFixed(2)}deg`);
                style.setProperty("--visual-scale", (0.86 + transition * 0.18).toFixed(3));
                style.setProperty("--dual-distance", `${dualDistance.toFixed(1)}px`);
                style.setProperty("--dual-distance-negative", `${(-dualDistance).toFixed(1)}px`);
                style.setProperty("--dual-line-scale", ((dualDistance * 2) / 380).toFixed(3));
                style.setProperty("--dual-core-scale", (0.82 + transition * 0.24).toFixed(3));
                break;
            }
            case "gather": {
                style.setProperty("--visual-rotate", `${(i * 12 + transition * 64).toFixed(2)}deg`);
                style.setProperty("--visual-scale", (0.82 + transition * 0.3).toFixed(3));
                style.setProperty("--self-opacity", Math.max(0, (transition - 0.58) / 0.42).toFixed(3));
                style.setProperty("--self-scale", (0.42 + transition * 0.78).toFixed(3));
                style.setProperty("--cell-ring-scale", (0.7 + transition * 0.4).toFixed(3));

                const scatter = 1 - transition;
                const cellScale = (0.68 + transition * 1.18).toFixed(3);
                for (let c = 0; c < meta.cells.length; c += 1) {
                    const [ox, oy] = cellOffsets[c] || [0, 0];
                    const cellStyle = meta.cells[c].style;
                    cellStyle.setProperty("--cell-x", `${(ox * cellSpreadScale * scatter).toFixed(1)}px`);
                    cellStyle.setProperty("--cell-y", `${(oy * cellSpreadScale * scatter).toFixed(1)}px`);
                    cellStyle.setProperty("--cell-scale", cellScale);
                }
                break;
            }
            case "branch": {
                style.setProperty("--visual-rotate", `${(transition * 220 + i * 12).toFixed(2)}deg`);
                style.setProperty("--visual-scale", (0.86 + transition * 0.18).toFixed(3));
                style.setProperty("--branch-grow", (0.08 + transition * 0.92).toFixed(3));
                break;
            }
            case "mirror": {
                const mirrorDistance = Math.min(34 + (1 - transition) * 156, visualDistanceLimit);
                style.setProperty("--visual-rotate", `${(transition * -18).toFixed(2)}deg`);
                style.setProperty("--visual-scale", (0.82 + transition * 0.2).toFixed(3));
                style.setProperty("--mirror-distance", `${mirrorDistance.toFixed(1)}px`);
                style.setProperty("--mirror-distance-negative", `${(-mirrorDistance).toFixed(1)}px`);
                style.setProperty("--mirror-line-scale", ((mirrorDistance * 2) / 380).toFixed(3));
                style.setProperty("--mirror-return", `${(12 + transition * 58).toFixed(2)}deg`);
                style.setProperty("--mirror-ring-opacity", (transition * 0.8).toFixed(3));
                style.setProperty("--mirror-ring-scale", (0.45 + transition * 0.82).toFixed(3));
                break;
            }
            case "network": {
                style.setProperty("--visual-rotate", `${(transition * 220 + i * 12).toFixed(2)}deg`);
                style.setProperty("--visual-scale", (0.86 + transition * 0.18).toFixed(3));
                style.setProperty("--network-grow", (0.12 + transition * 0.88).toFixed(3));
                break;
            }
            case "replace": {
                const wave = Math.abs(Math.sin(transition * Math.PI));
                style.setProperty("--visual-rotate", `${(transition * 12).toFixed(2)}deg`);
                style.setProperty("--visual-scale", "1");
                style.setProperty("--replace-a", (0.28 + wave * 0.72).toFixed(3));
                style.setProperty("--replace-b", (1 - wave * 0.62).toFixed(3));
                break;
            }
            case "spiral": {
                style.setProperty("--visual-rotate", `${(transition * 220 + i * 12).toFixed(2)}deg`);
                style.setProperty("--visual-scale", (0.86 + transition * 0.18).toFixed(3));
                style.setProperty("--wave-scale", (0.34 + transition * 0.9).toFixed(3));
                style.setProperty("--wave-opacity", (0.18 + transition * 0.82).toFixed(3));
                break;
            }
            default:
                break;
        }
    }
}

function drawBackground() {
    context.clearRect(0, 0, width, height);

    const centerX = width * 0.5;
    const centerY = height * 0.5;
    const scrollTurn = scrollProgress * Math.PI * 11;
    const pulse = 0.85 + Math.sin(time * 0.00075) * 0.15;

    if (bgGradient) {
        context.globalAlpha = pulse;
        context.fillStyle = bgGradient;
        context.fillRect(0, 0, width, height);
        context.globalAlpha = 1;
    }

    context.save();
    context.translate(centerX, centerY);
    context.rotate(scrollTurn * 0.14);

    drawSpiral(scrollTurn);
    drawOrbitingPoints(scrollTurn);

    context.restore();
}

const spiralColors = [
    "rgba(120, 213, 215, 0.25)",
    "rgba(224, 189, 98, 0.2)",
    "rgba(217, 134, 159, 0.18)"
];

function drawSpiral(scrollTurn) {
    context.lineWidth = 1.12;
    const radiusScale = Math.min(width, height) * 0.018;
    const timePhase = time * 0.0005;
    const turnOffset = scrollTurn * 0.3;

    for (let arm = 0; arm < 3; arm += 1) {
        context.beginPath();
        const armOffset = (Math.PI * 2 * arm) / 3 + turnOffset;

        for (let step = 0; step < 190; step += 1) {
            const t = (step * 2.4) / 27;
            const radius = 8 + t * radiusScale;
            const angle = t * 0.72 + armOffset;
            const wobble = Math.sin(t * 0.55 + timePhase) * 5.4;
            const r = radius + wobble;
            const x = Math.cos(angle) * r;
            const y = Math.sin(angle) * r * 0.72;

            if (step === 0) {
                context.moveTo(x, y);
            } else {
                context.lineTo(x, y);
            }
        }

        context.strokeStyle = spiralColors[arm];
        context.stroke();
    }
}

function drawOrbitingPoints(scrollTurn) {
    const maxRadius = Math.max(width, height) * 0.72;
    const scrollPhase = scrollProgress * Math.PI * 2;
    const driftTime = time * 0.00042;
    const spinTime = time * 0.00006;
    const alphaTime = time * 0.00075;

    for (let i = 0; i < points.length; i += 1) {
        const point = points[i];
        const drift = Math.sin(driftTime * point.speed + point.phase) * 12;
        const radius = point.radius + drift;
        const distanceFade = 1 - radius / maxRadius;
        if (distanceFade <= 0) continue;

        const alpha = distanceFade * (0.22 + Math.sin(alphaTime + i) * 0.09);
        if (alpha <= 0.01) continue;

        const angle = point.turn + scrollTurn + spinTime * point.speed;
        const perspective = 0.58 + Math.sin(angle + scrollPhase) * 0.2;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius * perspective;

        context.beginPath();
        context.fillStyle = `rgba(${point.rgb}, ${alpha.toFixed(3)})`;
        context.arc(x, y, point.size, 0, Math.PI * 2);
        context.fill();
    }
}

function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
}

function smoothStep(value) {
    return value * value * (3 - 2 * value);
}

function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function animate(now) {
    time = now;
    stepAutoScroll(now);
    scrollProgress += (targetScrollProgress - scrollProgress) * 0.14;
    updateScenes();
    drawBackground();
    rafId = requestAnimationFrame(animate);
}

function handleVisibilityChange() {
    if (document.hidden) {
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
    } else if (rafId === null) {
        rafId = requestAnimationFrame(animate);
    }
}

window.addEventListener("resize", resize);
window.addEventListener("scroll", updateScroll, { passive: true });
window.addEventListener("wheel", cancelAutoScroll, { passive: true });
window.addEventListener("touchstart", cancelAutoScroll, { passive: true });
document.addEventListener("visibilitychange", handleVisibilityChange);

thinkButton.addEventListener("click", advanceThought);
brandLink?.addEventListener("click", (e) => {
    e.preventDefault();
    smoothScrollToPanel(0);
});

if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(measureLayout);
}

resize();
markSettled(false);
rafId = requestAnimationFrame(animate);

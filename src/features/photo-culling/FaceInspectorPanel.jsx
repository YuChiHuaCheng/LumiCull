import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, FolderOpen, Layers, Loader2, RefreshCw, ScanFace, Search, Square } from 'lucide-react';
import { getFaceNormBox } from '../../shared/results/photo-results';
import { computeFaceCropStyle } from '../../shared/results/cross-frame-faces';
import { DUR_VIEW, EASE_ENTER, playFlip, prefersReducedMotion } from '../../shared/motion/motion';

const LIMITATION_COPY = {
    small_faces: '存在远景小脸，必要时放大核对',
    low_resolution_preview: '当前预览分辨率较低',
    embedded_preview: '当前为 RAW 内嵌预览',
    face_mesh_unavailable: '眼部细查引擎暂不可用',
};

/**
 * Ranks detected faces by photographic subject prominence (area + focus sharpness + optical center)
 * and cleanly separates foreground primary subjects from out-of-focus/tiny background bystanders.
 */
export function buildOrderedFaceEntries(faceSummary, imageSize, tab = 'all') {
    if (!faceSummary) {
        return {
            entries: [],
            allEntries: [],
            attentionEntries: [],
            primaryEntries: [],
            backgroundEntries: [],
            primaryRiskCount: 0,
            unlocatableCount: 0,
        };
    }

    const inspected = (faceSummary.faces || []).map((face, idx) => {
        const fixedIndex = Number.isInteger(face.index) && face.index > 0 ? face.index : idx + 1;
        const closed = face.eye_state === 'closed' || face.is_blink;
        const soft = Boolean(face.is_blur);
        const uncertain = !closed && face.eye_state === 'uncertain';
        const open = !closed && !uncertain && face.eye_state === 'open';
        const needsAttention = closed || soft || uncertain;
        const tier = closed || soft ? 0 : uncertain ? 1 : 3;
        const box = getFaceNormBox(face, imageSize);
        const area = box && box.w > 0 && box.h > 0 ? box.w * box.h : 0;
        const sharpness = Number.isFinite(face.laplacian) ? Math.max(0, face.laplacian) : 0;
        const centerDist = box ? Math.hypot((box.x + box.w / 2) - 0.5, (box.y + box.h / 2) - 0.45) : 0.6;
        return {
            key: `inspected-${fixedIndex}-${idx}`,
            kind: 'inspected',
            fixedIndex,
            face,
            box,
            area,
            sharpness,
            centerDist,
            closed,
            soft,
            uncertain,
            open,
            needsAttention,
            tier,
        };
    });

    const uninspectedLocatable = [];
    let unlocatableCount = 0;
    const rawUninspected = faceSummary.uninspectedFaces || [];
    for (let i = 0; i < rawUninspected.length; i++) {
        const face = rawUninspected[i];
        const fixedIndex = Number.isInteger(face.index) && face.index > 0
            ? face.index
            : inspected.length + i + 1;
        const box = getFaceNormBox(face, imageSize);
        if (box) {
            const area = box.w > 0 && box.h > 0 ? box.w * box.h : 0;
            const centerDist = Math.hypot((box.x + box.w / 2) - 0.5, (box.y + box.h / 2) - 0.45);
            uninspectedLocatable.push({
                key: `uninspected-${fixedIndex}-${i}`,
                kind: 'uninspected',
                fixedIndex,
                face,
                box,
                area,
                sharpness: 0,
                centerDist,
                closed: false,
                soft: false,
                uncertain: false,
                open: false,
                needsAttention: true,
                tier: 2,
            });
        } else {
            unlocatableCount++;
        }
    }
    const missingUninspectedObjects = Math.max(0, (faceSummary.uninspectedCount || 0) - rawUninspected.length);
    unlocatableCount += missingUninspectedObjects;

    const combined = [...inspected, ...uninspectedLocatable];
    const maxArea = combined.reduce((m, item) => Math.max(m, item.area || 0), 0);
    const maxSharp = inspected.reduce((m, item) => Math.max(m, item.sharpness || 0), 0);

    const scored = combined.map((item) => {
        const relArea = maxArea > 0 ? (item.area || 0) / maxArea : 1;
        const relSharp = item.kind === 'inspected' && maxSharp > 0
            ? Math.min(1, (item.sharpness || 0) / maxSharp)
            : (item.kind === 'inspected' ? 0.5 : 0.15);
        const centerBonus = Math.max(0.25, 1 - Math.min(0.75, item.centerDist || 0.5));
        const prominence = item.kind === 'uninspected'
            ? relArea * 0.45 + centerBonus * 0.12
            : relArea * 0.52 + relSharp * 0.36 + centerBonus * 0.12;
        return { ...item, relArea, relSharp, prominence };
    });

    const byProminence = [...scored].sort((a, b) => (b.prominence - a.prominence) || (a.fixedIndex - b.fixedIndex));

    let primaryEntries = [];
    let backgroundEntries = [];

    if (byProminence.length <= 2) {
        primaryEntries = byProminence;
    } else {
        const lead = byProminence[0];
        primaryEntries.push(lead);
        for (let i = 1; i < byProminence.length; i++) {
            const item = byProminence[i];
            const isSmallBackground = item.relArea < 0.38;
            const isSoftBackground = item.kind === 'inspected' && item.soft && item.relSharp < 0.32 && item.relArea < 0.72;
            const isUninspectedTail = item.kind === 'uninspected' && item.relArea < 0.55;
            if (!isSmallBackground && !isSoftBackground && !isUninspectedTail && primaryEntries.length < 4) {
                primaryEntries.push(item);
            } else {
                backgroundEntries.push(item);
            }
        }
    }

    const primarySet = new Set(primaryEntries.map((item) => item.key));
    const annotated = byProminence.map((item) => ({
        ...item,
        isPrimarySubject: primarySet.has(item.key),
    }));

    primaryEntries = annotated.filter((item) => item.isPrimarySubject);
    backgroundEntries = annotated.filter((item) => !item.isPrimarySubject);

    const primaryRiskCount = primaryEntries.filter((item) => item.needsAttention).length;
    const all = annotated;
    const attention = [...primaryEntries.filter((item) => item.needsAttention), ...backgroundEntries.filter((item) => item.needsAttention)];

    return {
        entries: tab === 'attention' ? (attention.length ? attention : primaryEntries) : all,
        allEntries: all,
        attentionEntries: attention,
        primaryEntries,
        backgroundEntries,
        primaryRiskCount,
        unlocatableCount,
    };
}

function getFaceCaption(entry, showDebugMetrics = false) {
    if (entry.kind === 'uninspected') {
        return { dot: 'bg-warning', label: '待查', tone: 'text-warning' };
    }
    if (entry.closed) {
        return {
            dot: 'bg-danger',
            label: entry.soft ? '闭眼 · 微糊' : '闭眼',
            tone: 'text-app-text',
        };
    }
    if (entry.soft) {
        return {
            dot: 'bg-danger',
            label: entry.uncertain ? '微糊 · 存疑' : '微糊',
            tone: 'text-app-text',
        };
    }
    if (entry.uncertain) {
        return { dot: 'bg-warning', label: '眼态存疑', tone: 'text-app-text' };
    }
    if (showDebugMetrics && Number.isFinite(entry.face?.laplacian)) {
        return { dot: 'bg-success', label: `清晰 · 睁眼 · FM ${Math.round(entry.face.laplacian)}`, tone: 'text-app-text-secondary' };
    }
    return { dot: 'bg-success', label: '清晰 · 睁眼', tone: 'text-app-text-secondary' };
}

function FaceCropCard({
    entry,
    compact = false,
    active,
    src,
    imageSize,
    showDebugMetrics,
    canCrossFrame,
    groupSize,
    onFocusEntry,
    onHoverEntry,
    onOpenCrossFrameFace,
    registerRef,
}) {
    const isUninspected = entry.kind === 'uninspected';
    const box = entry.box;
    const crop = !isUninspected ? entry.face.image_b64 : null;
    const cropStyle = !crop && src && box?.w > 0 && box.h > 0
        ? computeFaceCropStyle(src, box, 1.0, {
            imageSize,
            containerAspect: compact ? 1 : 4 / 3,
        })
        : null;
    const caption = getFaceCaption(entry, showDebugMetrics);
    const debugSuffix = showDebugMetrics && !isUninspected && Number.isFinite(entry.face?.laplacian) && !caption.label.includes('FM')
        ? ` · FM ${Math.round(entry.face.laplacian)}`
        : '';

    const borderClass = active
        ? 'border-accent ring-1 ring-accent/70'
        : isUninspected
            ? 'border-dashed border-warning/45 hover:border-warning/80'
            : 'border-[color:var(--hairline)] hover:border-[color:var(--hairline-hover)]';

    return (
        <button
            ref={registerRef}
            type="button"
            data-face-key={entry.key}
            onClick={() => onFocusEntry(entry)}
            onMouseEnter={() => onHoverEntry?.(entry.key)}
            onMouseLeave={() => onHoverEntry?.(null)}
            onFocus={() => onHoverEntry?.(entry.key)}
            onBlur={() => onHoverEntry?.(null)}
            aria-pressed={active}
            aria-label={`聚焦第 ${entry.fixedIndex} 人，${caption.label}`}
            className={`group relative overflow-hidden rounded-[6px] border text-left transition-colors duration-micro ease-enter ${borderClass} bg-stage-deep`}
        >
            {/* Unobstructed portrait crop — zero sticker badges pasted over the face */}
            <div className={`relative flex w-full items-center justify-center overflow-hidden bg-stage-deep ${compact ? 'aspect-square' : 'aspect-[4/3]'}`}>
                {crop ? (
                    <img
                        alt=""
                        draggable={false}
                        className="h-full w-full select-none object-cover"
                        src={crop.startsWith('data:') ? crop : `data:image/jpeg;base64,${crop}`}
                    />
                ) : cropStyle ? (
                    <div
                        className="h-full w-full bg-no-repeat"
                        style={cropStyle}
                    />
                ) : (
                    <span className="font-mono text-[10px] text-app-text-tertiary">NO CROP</span>
                )}

                {canCrossFrame && entry.box && (
                    <span
                        role="button"
                        tabIndex={0}
                        title={`跨 ${groupSize} 帧对比 #${String(entry.fixedIndex).padStart(2, '0')} 人`}
                        onClick={(event) => {
                            event.stopPropagation();
                            onOpenCrossFrameFace?.(entry);
                        }}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                event.stopPropagation();
                                onOpenCrossFrameFace?.(entry);
                            }
                        }}
                        className="absolute right-1.5 top-1.5 rounded-[4px] border border-white/15 bg-black/65 px-1.5 py-[2px] font-mono text-[9px] text-white/90 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 hover:border-white/35"
                    >
                        跨帧
                    </span>
                )}
            </div>

            {/* Quiet darkroom bottom edge caption: single status dot + photographer language */}
            <div className="flex items-center justify-between gap-1.5 bg-card px-2 py-1.5 text-[10.5px]">
                <span className={`flex min-w-0 items-center gap-1.5 truncate ${caption.tone}`}>
                    <span className={`h-[5px] w-[5px] shrink-0 rounded-full ${caption.dot}`} />
                    <span className="truncate">{caption.label}{debugSuffix}</span>
                </span>
                <span className="shrink-0 font-mono text-[9.5px] tabular-nums text-app-text-tertiary">
                    #{String(entry.fixedIndex).padStart(2, '0')}
                </span>
            </div>
        </button>
    );
}

export default function FaceInspectorPanel({
    sectionRef,
    activePhoto,
    result,
    faceSummary,
    src,
    imageSize,
    selectedKey,
    onFocusEntry,
    onHoverEntry,
    onResetZoom,
    onLocateOriginal,
    onRescanProject,
    groupUninspectedFiles = [],
    groupUninspectedFacesTotal = 0,
    isDeepInspecting = false,
    deepInspectingFiles = [],
    deepInspectCompletedFiles = [],
    onInspectRemainingFaces,
    onCancelDeepInspect,
    isScanning,
    faceScreenRects = null,
    canCrossFrame = false,
    groupSize = 0,
    onOpenCrossFrameFace,
    showDebugMetrics = false,
}) {
    const [showBackground, setShowBackground] = useState(false);

    const {
        allEntries,
        primaryEntries,
        backgroundEntries,
        unlocatableCount,
    } = useMemo(
        () => buildOrderedFaceEntries(faceSummary, imageSize, 'all'),
        [faceSummary, imageSize]
    );

    const cardRefs = useRef(new Map());
    const cardAnimsRef = useRef([]);
    const animatedPhotoRef = useRef(null);

    // Reset background disclosure and cancel active fly-in animations on photo switch
    useEffect(() => {
        setShowBackground(false);
        for (const anim of cardAnimsRef.current) {
            try { anim?.cancel(); } catch {}
        }
        cardAnimsRef.current = [];
        if (animatedPhotoRef.current !== activePhoto) {
            animatedPhotoRef.current = null;
        }
    }, [activePhoto]);

    // Auto-expand background section if user focused a background face via F cycling
    useEffect(() => {
        if (!selectedKey) return;
        if (backgroundEntries.some((entry) => entry.key === selectedKey)) {
            setShowBackground(true);
        }
    }, [selectedKey, backgroundEntries]);

    // Shared-element fly-in from photo face rects -> primary face cards (200ms, stagger 30ms)
    useLayoutEffect(() => {
        if (!activePhoto || !primaryEntries.length) return;
        if (!faceScreenRects || faceScreenRects.photo !== activePhoto) return;
        if (animatedPhotoRef.current === activePhoto) return;
        animatedPhotoRef.current = activePhoto;
        if (prefersReducedMotion()) return;

        for (const anim of cardAnimsRef.current) {
            try { anim?.cancel(); } catch {}
        }
        cardAnimsRef.current = [];

        const rects = faceScreenRects.rects || {};
        primaryEntries.slice(0, 4).forEach((entry, idx) => {
            const firstRect = rects[entry.key];
            const el = cardRefs.current.get(entry.key);
            if (!firstRect || !el) return;
            const anim = playFlip(el, firstRect, {
                duration: DUR_VIEW,
                easing: EASE_ENTER,
                delay: idx * 30,
                fromOpacity: 0.45,
                toOpacity: 1,
            });
            if (anim) cardAnimsRef.current.push(anim);
        });
    }, [activePhoto, faceScreenRects, primaryEntries]);

    const limitationsText = useMemo(() => {
        return (faceSummary?.limitations || [])
            .map((code) => LIMITATION_COPY[code])
            .filter(Boolean);
    }, [faceSummary?.limitations]);

    const isFailed = result?.verdict === 'failed';
    const isUnanalyzed = !result;
    const noFacesDetected = !isFailed && !isUnanalyzed
        && faceSummary?.detectedTotal === 0
        && !faceSummary?.unknownCoverage;

    const uninspectedCount = faceSummary?.uninspectedCount || 0;
    const isCurrentPhotoQueued = Boolean(isDeepInspecting && activePhoto && deepInspectingFiles.includes(activePhoto));
    const isCurrentPhotoDone = Boolean(isCurrentPhotoQueued && deepInspectCompletedFiles.includes(activePhoto));
    const hasGroupExtraUninspected = groupUninspectedFiles.length > 1;
    const showDeepInspectActions = Boolean(
        onInspectRemainingFaces && (
            uninspectedCount > 0
            || isCurrentPhotoQueued
            || (isDeepInspecting && hasGroupExtraUninspected)
        )
    );
    const deepProgressPercent = deepInspectingFiles.length > 1
        ? Math.min(100, Math.round((deepInspectCompletedFiles.length / deepInspectingFiles.length) * 100))
        : 0;

    // Hide empty face section noise if unanalyzed or no faces? Keep a single quiet line so photographer knows.
    return (
        <section ref={sectionRef} className="pt-3">
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <h2 className="panel-label">眼部检视</h2>
                    {!isFailed && !isUnanalyzed && primaryEntries.length > 0 && (
                        <span className="font-mono text-[10px] tabular-nums text-app-text-tertiary">
                            主体 {primaryEntries.length}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-1.5">
                    {canCrossFrame && allEntries.length > 0 && (
                        <button
                            type="button"
                            onClick={() => {
                                const target = allEntries.find((item) => item.key === selectedKey) || primaryEntries[0] || allEntries[0];
                                if (target) onOpenCrossFrameFace?.(target);
                            }}
                            title={`在当前 ${groupSize} 张连拍中横向对比该人物的局部表情`}
                            className="inline-flex h-5 items-center gap-1 rounded-[4px] border border-[color:var(--hairline)] bg-input px-1.5 font-mono text-[9.5px] font-medium text-app-text-secondary transition-colors hover:border-[color:var(--hairline-hover)] hover:text-app-text"
                        >
                            <Layers className="h-2.5 w-2.5" />
                            跨帧找人
                        </button>
                    )}
                    {allEntries.length > 0 && (
                        <span className="font-mono text-[10px] text-app-text-tertiary" title="按 F 轮切聚焦人脸眼部">
                            <kbd className="kbd-cap">F</kbd> 轮切
                        </span>
                    )}
                </div>
            </div>

            {isFailed ? (
                <div className="mt-2 rounded-[5px] border border-danger/30 bg-danger/[0.06] px-2.5 py-2 text-[11px] text-app-text-secondary">
                    <div className="font-medium text-danger">暂无法检视人脸</div>
                    <div className="mt-0.5 text-[10.5px]">{result.reason || '照片读取或解析失败'}</div>
                </div>
            ) : isUnanalyzed ? (
                <div className="mt-2 text-[11px] text-app-text-tertiary">
                    {isScanning ? '正在分析人脸与眼部清晰度…' : '尚未质检'}
                </div>
            ) : noFacesDetected ? (
                <div className="mt-2 text-[11px] text-app-text-tertiary">
                    未检测到明显人脸
                </div>
            ) : (
                <>
                    {/* Unknown coverage warning for legacy projects */}
                    {faceSummary.unknownCoverage && (
                        <div className="mt-2 rounded-[5px] border border-warning/35 bg-warning/[0.06] px-2.5 py-2 text-[11px]">
                            <div className="flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5 text-warning">
                                    <AlertTriangle className="h-3 w-3 shrink-0" />
                                    旧记录缺少覆盖统计
                                </span>
                                {onRescanProject && (
                                    <button
                                        type="button"
                                        disabled={isScanning || isDeepInspecting}
                                        onClick={onRescanProject}
                                        className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-accent hover:underline disabled:opacity-45"
                                    >
                                        <RefreshCw className="h-3 w-3" />
                                        重新质检
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Primary Subjects Grid (1 large or 2-col crisp crops) */}
                    {primaryEntries.length > 0 && (
                        <div className={`face-cards-grid mt-2 grid gap-2 ${primaryEntries.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                            {primaryEntries.map((entry) => (
                                <FaceCropCard
                                    key={entry.key}
                                    entry={entry}
                                    active={selectedKey === entry.key}
                                    src={src}
                                    imageSize={imageSize}
                                    showDebugMetrics={showDebugMetrics}
                                    canCrossFrame={canCrossFrame}
                                    groupSize={groupSize}
                                    onFocusEntry={onFocusEntry}
                                    onHoverEntry={onHoverEntry}
                                    onOpenCrossFrameFace={onOpenCrossFrameFace}
                                    registerRef={(node) => {
                                        if (node) cardRefs.current.set(entry.key, node);
                                        else cardRefs.current.delete(entry.key);
                                    }}
                                />
                            ))}
                        </div>
                    )}

                    {/* Collapsed background bystanders disclosure row */}
                    {backgroundEntries.length > 0 && (
                        <div className="mt-2">
                            <button
                                type="button"
                                aria-expanded={showBackground}
                                onClick={() => setShowBackground((v) => !v)}
                                className="flex w-full items-center justify-between rounded-[5px] border border-[color:var(--hairline)] bg-input/60 px-2.5 py-1.5 text-[11px] text-app-text-secondary transition-colors hover:border-[color:var(--hairline-hover)] hover:text-app-text"
                            >
                                <span className="flex items-center gap-1.5">
                                    {showBackground ? <ChevronDown className="h-3 w-3 opacity-70" /> : <ChevronRight className="h-3 w-3 opacity-70" />}
                                    <span>+{backgroundEntries.length} 背景人物</span>
                                </span>
                                <span className="font-mono text-[10px] text-app-text-tertiary">
                                    {showBackground ? '收起' : '展开'}
                                </span>
                            </button>

                            {showBackground && (
                                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                                    {backgroundEntries.map((entry) => (
                                        <FaceCropCard
                                            key={entry.key}
                                            entry={entry}
                                            compact
                                            active={selectedKey === entry.key}
                                            src={src}
                                            imageSize={imageSize}
                                            showDebugMetrics={showDebugMetrics}
                                            canCrossFrame={canCrossFrame}
                                            groupSize={groupSize}
                                            onFocusEntry={onFocusEntry}
                                            onHoverEntry={onHoverEntry}
                                            onOpenCrossFrameFace={onOpenCrossFrameFace}
                                        />
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* On-demand deep inspection bar (only shown when uninspected faces exist) */}
                    {showDeepInspectActions && (
                        <div className="mt-2 space-y-1.5">
                            {isDeepInspecting ? (
                                <div
                                    role="status"
                                    className="relative overflow-hidden rounded-[5px] border border-accent/40 bg-accent/[0.08] px-2.5 py-2"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                                        <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-app-text">
                                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
                                            <span className="truncate">
                                                {isCurrentPhotoQueued
                                                    ? (deepInspectingFiles.length > 1
                                                        ? (isCurrentPhotoDone
                                                            ? `本张已更新 · 其余帧 ${deepInspectCompletedFiles.length}/${deepInspectingFiles.length}`
                                                            : `正在细查本组（${deepInspectCompletedFiles.length}/${deepInspectingFiles.length}）…`)
                                                        : `正在细查剩余 ${uninspectedCount} 张脸…`)
                                                    : `正在补查其他照片（${deepInspectCompletedFiles.length}/${deepInspectingFiles.length}）`}
                                            </span>
                                        </span>
                                        {onCancelDeepInspect && (
                                            <button
                                                type="button"
                                                onClick={onCancelDeepInspect}
                                                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[4px] border border-app-border-strong bg-card px-2 text-[10.5px] font-medium text-app-text transition-colors hover:border-danger/60 hover:bg-danger/10 hover:text-danger"
                                            >
                                                <Square className="h-2.5 w-2.5 fill-current" />
                                                停止补查
                                            </button>
                                        )}
                                    </div>
                                    <span
                                        className="progress-scale-bar pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-accent opacity-85"
                                        style={{
                                            transform: `scaleX(${
                                                deepInspectingFiles.length > 1
                                                    ? Math.max(0.08, deepProgressPercent / 100)
                                                    : 0.65
                                            })`,
                                        }}
                                    />
                                </div>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        disabled={isScanning || !activePhoto}
                                        onClick={() => activePhoto && onInspectRemainingFaces([activePhoto])}
                                        className="flex h-7 w-full items-center justify-center gap-1.5 rounded-[5px] border border-warning/40 bg-warning/10 px-2.5 text-[11px] font-medium text-warning transition-colors hover:border-warning/70 hover:bg-warning/15 disabled:cursor-not-allowed disabled:opacity-45"
                                    >
                                        <ScanFace className="h-3.5 w-3.5 shrink-0" />
                                        <span className="truncate">
                                            继续细查剩余 <span className="font-mono tabular-nums">{uninspectedCount}</span> 张脸
                                        </span>
                                    </button>
                                    {hasGroupExtraUninspected && (
                                        <button
                                            type="button"
                                            disabled={isScanning}
                                            onClick={() => onInspectRemainingFaces(groupUninspectedFiles)}
                                            className="flex h-6 w-full items-center justify-center gap-1 rounded-[5px] border border-[color:var(--hairline)] bg-input px-2 text-[10.5px] font-medium text-app-text-secondary transition-colors hover:border-[color:var(--hairline-hover)] hover:text-app-text disabled:cursor-not-allowed disabled:opacity-45"
                                        >
                                            <span className="truncate">
                                                补查本组 {groupUninspectedFiles.length} 张（共 {groupUninspectedFacesTotal} 张待查）
                                            </span>
                                        </button>
                                    )}
                                </>
                            )}
                        </div>
                    )}

                    {/* Unlocatable uninspected notice */}
                    {unlocatableCount > 0 && (
                        <div className="mt-2 flex items-center justify-between gap-2 rounded-[5px] border border-dashed border-warning/40 bg-warning/[0.05] px-2.5 py-1.5 text-[10.5px] text-warning">
                            <span>{unlocatableCount} 张待查暂无法定位</span>
                            <div className="flex items-center gap-1.5">
                                {onResetZoom && (
                                    <button
                                        type="button"
                                        onClick={onResetZoom}
                                        className="inline-flex items-center gap-1 text-app-text-secondary hover:text-app-text"
                                    >
                                        <Search className="h-3 w-3" />
                                        全图
                                    </button>
                                )}
                                {onLocateOriginal && (
                                    <button
                                        type="button"
                                        onClick={onLocateOriginal}
                                        className="inline-flex items-center gap-1 text-app-text-secondary hover:text-app-text"
                                    >
                                        <FolderOpen className="h-3 w-3" />
                                        原片
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Subtle preview limitation note only in debug mode or when preview is degraded */}
                    {showDebugMetrics && limitationsText.length > 0 && (
                        <div className="mt-2 rounded-[4px] border border-[color:var(--hairline)] bg-input px-2 py-1 text-[10px] leading-4 text-app-text-tertiary">
                            {limitationsText.join(' · ')}
                        </div>
                    )}
                </>
            )}
        </section>
    );
}

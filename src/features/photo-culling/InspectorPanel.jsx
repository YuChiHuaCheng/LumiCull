import React, { useMemo, useState } from 'react';
import {
    AlertTriangle,
    Bookmark,
    Check,
    ChevronDown,
    ChevronRight,
    Columns2,
    Crown,
    Eye,
    Flag,
    FolderOpen,
    LockKeyhole,
    RotateCcw,
    Star,
    Undo2,
    X,
} from 'lucide-react';
import OpticalHistogram from './OpticalHistogram';
import FaceInspectorPanel from './FaceInspectorPanel';
import { Bridge } from '../../shared/bridge/electron-bridge';
import { VERDICTS } from '../../shared/results/photo-results';

const RATINGS = [1, 2, 3, 4, 5];

function statusLabel(verdict) {
    if (verdict === VERDICTS.KEEP) return '保留';
    if (verdict === VERDICTS.REJECT) return '淘汰';
    if (verdict === VERDICTS.REVIEW) return '待定';
    if (verdict === VERDICTS.FAILED) return '失败';
    return '待检';
}

function statusDotClass(verdict) {
    if (verdict === VERDICTS.KEEP) return 'bg-success';
    if (verdict === VERDICTS.REJECT) return 'bg-danger';
    if (verdict === VERDICTS.REVIEW) return 'bg-warning';
    return 'bg-app-text-tertiary';
}

function scoreLabel(score) {
    if (score >= 85) return '优秀';
    if (score >= 70) return '可用';
    if (score >= 50) return '待定';
    return '淘汰';
}

function inferPhotoType(filename = '') {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    if (['cr3', 'cr2', 'arw', 'nef', 'raf', 'dng', 'orf', 'rw2'].includes(ext)) return 'RAW';
    if (ext === 'png') return 'PNG';
    return 'JPG';
}

/**
 * Strips internal algorithm diagnostics (variance, FM numbers, raw scores) from dimension text
 * so photographers see clean optical descriptions unless debug mode is explicitly enabled.
 */
function humanizeCheckReason(reason = '', showDebugMetrics = false) {
    if (!reason || showDebugMetrics) return reason;
    return reason
        .replace(/[（(][^）)]*(?:方差|FM|拉普拉斯|均值|阈值|像素比|置信度|EAR|得分)[^）)]*[）)]/gi, '')
        .replace(/\bFM\s*\d+(?:\.\d+)?/gi, '')
        .replace(/\s{2,}/g, ' ')
        .replace(/[，,·\s]+$/g, '')
        .trim();
}

/**
 * Right Precision Darkroom Inspector (photographer decision flow):
 * Sticky top:
 *   1. File Identity + Sequence + Format + Compact Verdict/Score
 *   2. 3-Button Verdict Pad (保留 / 待定 / 淘汰)
 *   3. Unified single lightweight tag strip (主选 / 备选 + Stars + Flag + Undo)
 * Scrollable body:
 *   4. Primary Subject Face Crops (+ collapsed background bystanders)
 *   5. Single calm attention cue (primary subjects / burst / RAW+JPG conflict only)
 *   6. Compact Burst Block (when part of a burst)
 *   7. Slim Optical Histogram + Camera Shoulder-Screen Single-Line EXIF
 *   8. Collapsed Quality Details (default closed, debug internals hidden by default)
 */
export default function InspectorPanel({
    panelWidth = 300,
    className = '',
    activePhoto,
    activeIndex,
    totalCount,
    selectedResult,
    photoMetadata,
    opticalHudItems = [],
    activeVerdict,
    activeSourceBadge,
    displayScore,
    activeMeta = {},
    activeOverride,
    faceRiskSummaryText,
    activeGroup,
    activeGroupEval,
    groupIndex = 0,
    resultsByFile,
    getPhotoSrc,
    activeSrc,
    activeFaceSummary,
    zoom,
    onFocusFaceEntry,
    onHoverFaceEntry,
    onResetZoom,
    currentProjectPath,
    onRescanProject,
    activeGroupUninspected,
    isDeepInspecting,
    deepInspectingFiles,
    deepInspectCompletedFiles,
    onInspectRemainingFaces,
    onCancelDeepInspect,
    isScanning,
    faceScreenRects,
    faceSectionRef,
    verdictBtnRefs,
    keys,
    keyLabel,
    undoCount,
    inCompareMode = false,
    onChooseVerdict,
    onSetPickRole,
    onClearOverride,
    onRatePhoto,
    onToggleFlag,
    onUndo,
    onSelectMember,
    onCompareGroup,
    onKeepBestGroup,
    onOpenCrossFrameFace,
    onOpenShortcuts,
    activePair = null,
    activePairConflict = null,
    onSwitchPairMember,
    onResolvePairConflict,
    showDebugMetrics = false,
}) {
    const [detailsOpen, setDetailsOpen] = useState(false);

    const scoreDimensions = Array.isArray(selectedResult?.scoreBreakdown?.dimensions)
        ? selectedResult.scoreBreakdown.dimensions
        : [];
    const scoreCaps = Array.isArray(selectedResult?.scoreBreakdown?.caps)
        ? selectedResult.scoreBreakdown.caps
        : [];
    const engineChecks = (selectedResult?.engineResults || []).filter((item) =>
        ['focus', 'blink', 'exposure', 'subject'].includes(item.id) && !item.skipped
    );

    const scoreToneClass = (val) => {
        if (val >= 85) return 'text-success';
        if (val >= 70) return 'text-app-text';
        if (val >= 50) return 'text-warning';
        return 'text-danger';
    };

    const hasFaceRisk = Boolean(faceRiskSummaryText);
    const hasBurstRisk = Boolean(activeGroup && activeGroupEval?.needsReview);
    const hasPairConflict = Boolean(activePair && activePairConflict?.hasConflict);
    const attentionCount = (hasFaceRisk ? 1 : 0) + (hasBurstRisk ? 1 : 0) + (hasPairConflict ? 1 : 0);

    // Camera shoulder-screen single-line EXIF (strictly omits empty fields)
    const { exifLine, gearLine } = useMemo(() => {
        const dims = photoMetadata?.width && photoMetadata?.height
            ? `${photoMetadata.width}×${photoMetadata.height}`
            : (selectedResult?.imageSize?.width && selectedResult?.imageSize?.height
                ? `${selectedResult.imageSize.width}×${selectedResult.imageSize.height}`
                : '');
        const primaryParts = [
            ...opticalHudItems,
            dims,
        ].filter(Boolean);
        const gearParts = [
            photoMetadata?.camera || selectedResult?.camera || '',
            photoMetadata?.lens || selectedResult?.lens || '',
            photoMetadata?.capturedAt || '',
        ].filter(Boolean);
        return {
            exifLine: primaryParts.join(' · '),
            gearLine: gearParts.join(' · '),
        };
    }, [opticalHudItems, photoMetadata, selectedResult]);

    const formatTag = activePhoto ? (activePair ? 'RAW+JPG' : inferPhotoType(activePhoto)) : '';
    const fileSizeTag = selectedResult?.fileSize || photoMetadata?.fileSize || '';

    return (
        <aside
            className={`decision-panel shrink-0 !overflow-hidden !p-0 ${className}`}
            style={{ width: panelWidth }}
        >
            {/* STICKY TOP: File Identity + Verdict Pad + Unified Tag Row (never scrolls) */}
            <div className="shrink-0 border-b border-[color:var(--hairline)] bg-card px-3.5 pb-3 pt-3">
                {/* Line 1: Single-line filename + sequence & format */}
                <div className="flex items-baseline justify-between gap-2">
                    <div
                        className="min-w-0 flex-1 truncate font-mono text-[12px] font-medium text-app-text"
                        title={activePhoto || ''}
                    >
                        {activePhoto || '未选择照片'}
                    </div>
                    <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-app-text-tertiary">
                        {totalCount ? `${activeIndex + 1} / ${totalCount}` : '0 / 0'}
                        {formatTag ? ` · ${formatTag}` : ''}
                    </span>
                </div>

                {/* Compact status + score summary line (replaces oversized multi-box score header) */}
                <div className="mt-1.5 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-app-text">
                            <span className={`h-1.5 w-1.5 rounded-full ${statusDotClass(activeVerdict)}`} />
                            {statusLabel(activeVerdict)}
                        </span>
                        {activeSourceBadge && (
                            <span className={`inline-flex items-center gap-1 rounded-[3px] border px-1.5 py-[1px] font-mono text-[9.5px] ${activeSourceBadge.className}`}>
                                {activeSourceBadge.locked && <LockKeyhole className="h-2.5 w-2.5" />}
                                {activeSourceBadge.label}
                            </span>
                        )}
                        {fileSizeTag && (
                            <span className="font-mono text-[10px] text-app-text-tertiary">{fileSizeTag}</span>
                        )}
                    </div>
                    {displayScore != null && (
                        <button
                            type="button"
                            onClick={() => setDetailsOpen((v) => !v)}
                            title="点击展开/收起质检明细"
                            className="inline-flex shrink-0 items-baseline gap-1 font-mono tabular-nums text-app-text-secondary transition-colors hover:text-app-text"
                        >
                            <span className="text-[13px] font-semibold text-app-text">{displayScore}</span>
                            <span className="text-[10px] text-app-text-tertiary">{scoreLabel(displayScore)}</span>
                        </button>
                    )}
                </div>

                {/* RAW+JPG pair format switcher (only when paired) */}
                {activePair && activePair.files?.length > 1 && onSwitchPairMember && (
                    <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-[10px] text-app-text-tertiary">合卡预览</span>
                        <div className="flex items-center gap-1 rounded-[4px] border border-[color:var(--hairline)] bg-input p-0.5 font-mono text-[9.5px]">
                            {activePair.files.map((memberFile) => {
                                const ext = memberFile.split('.').pop()?.toUpperCase() || '';
                                const isCurrent = memberFile === activePhoto;
                                return (
                                    <button
                                        key={memberFile}
                                        type="button"
                                        aria-pressed={isCurrent}
                                        onClick={() => onSwitchPairMember(activePair.id, memberFile)}
                                        className={`rounded-[3px] px-1.5 py-0.5 transition-colors ${
                                            isCurrent
                                                ? 'bg-card-soft font-semibold text-app-text'
                                                : 'text-app-text-tertiary hover:text-app-text'
                                        }`}
                                        title={`切换查看 ${memberFile}`}
                                    >
                                        {ext}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* Tactile 3-button verdict pad (pinned) */}
                <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                    <button
                        ref={(el) => { if (verdictBtnRefs?.current) verdictBtnRefs.current.keep = el; }}
                        type="button"
                        disabled={!activePhoto}
                        className={`decision-button decision-keep !h-[34px] ${activeVerdict === VERDICTS.KEEP ? 'decision-keep-active' : ''}`}
                        aria-pressed={activeVerdict === VERDICTS.KEEP}
                        onClick={() => onChooseVerdict(VERDICTS.KEEP)}
                    >
                        <span className="flex items-center gap-1"><Check className="h-3.5 w-3.5" />保留</span>
                        <kbd className="kbd-cap">{keys.keep}</kbd>
                    </button>
                    <button
                        ref={(el) => { if (verdictBtnRefs?.current) verdictBtnRefs.current.review = el; }}
                        type="button"
                        disabled={!activePhoto}
                        className={`decision-button decision-review !h-[34px] ${activeVerdict === VERDICTS.REVIEW ? 'decision-review-active' : ''}`}
                        aria-pressed={activeVerdict === VERDICTS.REVIEW}
                        onClick={() => onChooseVerdict(VERDICTS.REVIEW)}
                    >
                        <span className="flex items-center gap-1"><Eye className="h-3.5 w-3.5" />待定</span>
                        <kbd className="kbd-cap">{keys.review}</kbd>
                    </button>
                    <button
                        ref={(el) => { if (verdictBtnRefs?.current) verdictBtnRefs.current.reject = el; }}
                        type="button"
                        disabled={!activePhoto}
                        className={`decision-button decision-reject !h-[34px] ${activeVerdict === VERDICTS.REJECT ? 'decision-reject-active' : ''}`}
                        aria-pressed={activeVerdict === VERDICTS.REJECT}
                        onClick={() => onChooseVerdict(VERDICTS.REJECT)}
                    >
                        <span className="flex items-center gap-1"><X className="h-3.5 w-3.5" />淘汰</span>
                        <kbd className="kbd-cap">{keys.reject}</kbd>
                    </button>
                </div>

                {/* Unified single lightweight tag strip: 主选 / 备选 + Stars + Flag + Undo */}
                <div className="mt-2 flex items-center justify-between gap-1 rounded-[5px] border border-[color:var(--hairline)] bg-input px-1.5 py-1">
                    {onSetPickRole && (
                        <div className="flex items-center gap-0.5" role="group" aria-label="主选与备选">
                            <button
                                type="button"
                                disabled={!activePhoto}
                                aria-pressed={activeMeta.pickRole === 'primary'}
                                onClick={() => activePhoto && onSetPickRole(activePhoto, activeMeta.pickRole === 'primary' ? null : 'primary')}
                                title="设为本场主选交付图（若尚未保留会自动保留并锁定）"
                                className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[4px] px-1.5 text-[10.5px] font-medium transition-colors disabled:opacity-40 ${
                                    activeMeta.pickRole === 'primary'
                                        ? 'bg-white/[0.14] text-app-text'
                                        : 'text-app-text-tertiary hover:bg-card-soft hover:text-app-text'
                                }`}
                            >
                                <Crown className="h-3 w-3" />
                                <span>主选</span>
                            </button>
                            <button
                                type="button"
                                disabled={!activePhoto}
                                aria-pressed={activeMeta.pickRole === 'backup'}
                                onClick={() => activePhoto && onSetPickRole(activePhoto, activeMeta.pickRole === 'backup' ? null : 'backup')}
                                title="设为备选图（与主选独立区分，可单独导出）"
                                className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[4px] px-1.5 text-[10.5px] font-medium transition-colors disabled:opacity-40 ${
                                    activeMeta.pickRole === 'backup'
                                        ? 'bg-card-soft text-app-text'
                                        : 'text-app-text-tertiary hover:bg-card-soft hover:text-app-text'
                                }`}
                            >
                                <Bookmark className="h-3 w-3" />
                                <span>备选</span>
                            </button>
                        </div>
                    )}

                    <div role="group" aria-label="星级评分" className="flex items-center gap-0">
                        {RATINGS.map((rating) => (
                            <button
                                type="button"
                                key={rating}
                                disabled={!activePhoto}
                                onClick={() => onRatePhoto(activeMeta.rating === rating ? 0 : rating)}
                                aria-label={`${rating} 星`}
                                aria-pressed={activeMeta.rating === rating}
                                title={activeMeta.rating === rating ? '清除星级 (0)' : `${rating} 星 (${rating})`}
                                className={`rounded p-[2px] transition-colors hover:text-accent ${
                                    activeMeta.rating >= rating ? 'text-accent' : 'text-app-text-tertiary/75'
                                }`}
                            >
                                <Star className="h-3 w-3" fill={activeMeta.rating >= rating ? 'currentColor' : 'none'} />
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-0.5">
                        <button
                            type="button"
                            aria-label="旗标"
                            disabled={!activePhoto}
                            aria-pressed={Boolean(activeMeta.flagged)}
                            title="切换旗标 (B)"
                            className={`flex h-6 w-6 items-center justify-center rounded-[4px] text-app-text-tertiary transition-colors hover:bg-card-soft hover:text-app-text disabled:opacity-35 ${
                                activeMeta.flagged ? 'bg-card-soft text-app-text' : ''
                            }`}
                            onClick={() => activePhoto && onToggleFlag(activePhoto)}
                        >
                            <Flag className="h-3 w-3" fill={activeMeta.flagged ? 'currentColor' : 'none'} />
                        </button>
                        <button
                            type="button"
                            aria-label="撤销"
                            title="撤销 (⌘Z)"
                            disabled={undoCount === 0}
                            className="flex h-6 w-6 items-center justify-center rounded-[4px] text-app-text-tertiary transition-colors hover:bg-card-soft hover:text-app-text disabled:opacity-35"
                            onClick={onUndo}
                        >
                            <Undo2 className="h-3 w-3" />
                        </button>
                        {activeOverride && onClearOverride && (
                            <button
                                type="button"
                                title="清除当前判定，恢复机器建议"
                                className="flex h-6 w-6 items-center justify-center rounded-[4px] text-app-text-tertiary transition-colors hover:bg-card-soft hover:text-app-text"
                                onClick={() => onClearOverride(activePhoto)}
                            >
                                <RotateCcw className="h-3 w-3" />
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* SCROLLABLE BODY: Primary Faces -> Calm Alert (if any) -> Burst -> Histogram + EXIF -> Collapsed Details */}
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3.5 pb-3">
                {/* 1. Primary Subject Face Crops (top priority immediately below sticky header) */}
                {activePhoto && (
                    <FaceInspectorPanel
                        sectionRef={faceSectionRef}
                        activePhoto={activePhoto}
                        result={selectedResult}
                        faceSummary={activeFaceSummary}
                        src={activeSrc}
                        imageSize={selectedResult?.imageSize || (photoMetadata?.width && photoMetadata?.height ? { width: photoMetadata.width, height: photoMetadata.height } : null)}
                        selectedKey={zoom?.faceKey}
                        onFocusEntry={onFocusFaceEntry}
                        onHoverEntry={onHoverFaceEntry}
                        onResetZoom={onResetZoom}
                        onLocateOriginal={() => {
                            const filePath = selectedResult?.originalPath || `${currentProjectPath}/${activePhoto}`;
                            Bridge.openFilePath(filePath);
                        }}
                        onRescanProject={onRescanProject}
                        groupUninspectedFiles={activeGroupUninspected?.files || []}
                        groupUninspectedFacesTotal={activeGroupUninspected?.totalUninspectedFaces || 0}
                        isDeepInspecting={isDeepInspecting}
                        deepInspectingFiles={deepInspectingFiles}
                        deepInspectCompletedFiles={deepInspectCompletedFiles}
                        onInspectRemainingFaces={onInspectRemainingFaces}
                        onCancelDeepInspect={onCancelDeepInspect}
                        isScanning={isScanning}
                        faceScreenRects={faceScreenRects}
                        canCrossFrame={Boolean(activeGroup && activeGroup.size >= 2 && onOpenCrossFrameFace)}
                        groupSize={activeGroup?.size || 0}
                        onOpenCrossFrameFace={onOpenCrossFrameFace}
                        showDebugMetrics={showDebugMetrics}
                    />
                )}

                {/* 2. Single restrained low-saturation attention block (primary subjects / burst / RAW+JPG only) */}
                {attentionCount > 0 && (
                    <div className="mt-3 rounded-[5px] border border-warning/30 bg-warning/[0.06] px-2.5 py-2">
                        <div className="space-y-1">
                            {hasPairConflict && (
                                <div className="text-[11px] text-warning">
                                    <div className="flex items-center gap-1.5 font-medium">
                                        <AlertTriangle className="h-3 w-3 shrink-0" />
                                        <span className="truncate">RAW+JPG 判定不一致：{activePairConflict.summary}</span>
                                    </div>
                                    {onResolvePairConflict && (
                                        <div className="mt-1.5 flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => onResolvePairConflict(activePair, VERDICTS.KEEP)}
                                                className="rounded-[3px] border border-success/40 bg-success/10 px-1.5 py-0.5 text-[10px] font-medium text-success hover:bg-success/20"
                                            >
                                                统一保留
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onResolvePairConflict(activePair, VERDICTS.REVIEW)}
                                                className="rounded-[3px] border border-warning/45 bg-warning/10 px-1.5 py-0.5 text-[10px] font-medium text-warning hover:bg-warning/20"
                                            >
                                                统一待定
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onResolvePairConflict(activePair, VERDICTS.REJECT)}
                                                className="rounded-[3px] border border-danger/45 bg-danger/10 px-1.5 py-0.5 text-[10px] font-medium text-danger hover:bg-danger/20"
                                            >
                                                统一淘汰
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                            {hasFaceRisk && (
                                <div className="flex items-center gap-1.5 text-[11px] text-warning">
                                    <AlertTriangle className="h-3 w-3 shrink-0" />
                                    <span className="truncate">{faceRiskSummaryText}</span>
                                </div>
                            )}
                            {hasBurstRisk && (
                                <button
                                    type="button"
                                    onClick={() => onCompareGroup(true)}
                                    className="flex w-full items-center justify-between gap-1.5 rounded-[4px] py-0.5 text-left text-[11px] text-warning transition-colors hover:text-app-text"
                                >
                                    <span className="flex min-w-0 items-center gap-1.5">
                                        <AlertTriangle className="h-3 w-3 shrink-0" />
                                        <span className="truncate">
                                            {activeGroupEval.primaryReason?.label || activeGroupEval.primaryReason?.shortLabel || '连拍组建议人工确认'}
                                        </span>
                                    </span>
                                    {!inCompareMode && <span className="shrink-0 font-medium">对比 ›</span>}
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {/* 3. Slim Optical Histogram + Camera Shoulder-Screen Single-Line EXIF */}
                {activePhoto && (
                    <OpticalHistogram
                        histogram={selectedResult?.histogram}
                        exposure={selectedResult?.exposure}
                        src={activeSrc}
                        exifLine={exifLine}
                        gearLine={gearLine}
                    />
                )}

                {/* 4. Compact Burst Block (only shown when current photo is in a burst group) */}
                {!inCompareMode && activeGroup && activeGroupEval && (
                    <div className="panel-section">
                        <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 font-mono text-[10.5px] font-medium text-app-text">
                                {activeGroupEval.category === 'manual_done' ? (
                                    <LockKeyhole className="h-3 w-3 text-app-text-secondary" />
                                ) : activeGroupEval.hasReliableBest ? (
                                    <Crown className="h-3 w-3 text-app-text-secondary" />
                                ) : null}
                                连拍 {groupIndex + 1}/{activeGroup.size}
                            </span>
                            <span
                                className="truncate font-mono text-[10px] text-app-text-tertiary"
                                title={activeGroup.bestFileName}
                            >
                                {activeGroupEval.category === 'manual_done'
                                    ? '人工已定案'
                                    : activeGroupEval.hasReliableBest
                                        ? `推荐 ${activeGroup.bestFileName}`
                                        : '建议对比挑选'}
                            </span>
                        </div>

                        <div className="mt-2 flex items-center gap-1 overflow-x-auto pb-0.5">
                            {activeGroup.files.slice(0, 8).map((name, idx) => {
                                const src = getPhotoSrc(name, resultsByFile.get(name));
                                const isCurrent = name === activePhoto;
                                const isBest = name === activeGroup.bestFileName && activeGroupEval.hasReliableBest;
                                return (
                                    <button
                                        key={name}
                                        type="button"
                                        title={name}
                                        aria-label={`连拍第 ${idx + 1} 张 ${name}`}
                                        aria-pressed={isCurrent}
                                        onClick={() => onSelectMember(name)}
                                        className={`relative h-8 w-10 shrink-0 overflow-hidden rounded-[3px] border bg-stage-deep transition-colors ${
                                            isCurrent
                                                ? 'border-app-text ring-1 ring-app-text/50'
                                                : 'border-[color:var(--hairline)] hover:border-[color:var(--hairline-hover)]'
                                        }`}
                                    >
                                        {src ? (
                                            <img src={`${src}?thumb`} alt="" draggable={false} className="h-full w-full object-cover" />
                                        ) : (
                                            <span className="font-mono text-[9px] text-app-text-tertiary">{idx + 1}</span>
                                        )}
                                        {isBest && (
                                            <Crown size={9} className="absolute left-0.5 top-0.5 rounded-[2px] bg-black/80 p-[1px] text-accent" />
                                        )}
                                    </button>
                                );
                            })}
                            {activeGroup.size > 8 && (
                                <span className="shrink-0 px-1 font-mono text-[9.5px] text-app-text-tertiary">
                                    +{activeGroup.size - 8}
                                </span>
                            )}
                        </div>

                        <div className="mt-2 flex gap-1.5">
                            <button
                                type="button"
                                className="toolbar-chip toolbar-chip-bordered flex-1 justify-center"
                                onClick={() => onCompareGroup(Boolean(activeGroupEval.needsReview))}
                            >
                                <Columns2 className="h-3 w-3" />
                                对比本组
                                <kbd className="kbd-cap">C</kbd>
                            </button>
                            {!activeGroupEval.needsReview && activeGroupEval.category !== 'manual_done' && (
                                <button
                                    type="button"
                                    disabled={isScanning || isDeepInspecting}
                                    className="toolbar-chip toolbar-chip-bordered justify-center px-2"
                                    title="仅保留本组推荐帧，淘汰其余未锁定帧"
                                    onClick={() => onKeepBestGroup(activeGroupEval)}
                                >
                                    <Crown className="h-3 w-3" />
                                    留最佳
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {/* 5. Default-Collapsed Quality Details (clean photographer language; debug internals hidden unless toggled) */}
                <div className="panel-section">
                    <div className="flex items-center justify-between gap-2">
                        <button
                            type="button"
                            aria-expanded={detailsOpen}
                            onClick={() => setDetailsOpen((v) => !v)}
                            className="flex flex-1 items-center gap-1 text-left"
                        >
                            {detailsOpen ? <ChevronDown className="h-3 w-3 text-app-text-tertiary" /> : <ChevronRight className="h-3 w-3 text-app-text-tertiary" />}
                            <span className="panel-label">质检明细</span>
                            {showDebugMetrics && Number.isFinite(selectedResult?.sharpnessScore) && (
                                <span className="ml-auto font-mono text-[10px] tabular-nums text-app-text-tertiary">
                                    FM {Math.round(selectedResult.sharpnessScore)}
                                </span>
                            )}
                        </button>
                        {activePhoto && (
                            <button
                                type="button"
                                onClick={() => {
                                    const filePath = selectedResult?.originalPath || `${currentProjectPath}/${activePhoto}`;
                                    Bridge.openFilePath(filePath);
                                }}
                                className="inline-flex items-center gap-1 text-[10px] text-app-text-tertiary transition-colors hover:text-app-text"
                                title="在访达/资源管理器中定位原片"
                            >
                                <FolderOpen className="h-3 w-3" />
                                <span>原片</span>
                            </button>
                        )}
                    </div>

                    {detailsOpen && (
                        <div className="mt-2.5 space-y-2">
                            {scoreDimensions.length > 0 ? (
                                <div className="space-y-1.5">
                                    {scoreDimensions.map((dim) => {
                                        const cleanReason = humanizeCheckReason(dim.reason, showDebugMetrics);
                                        return (
                                            <div key={dim.id} className="rounded-[4px] border border-[color:var(--hairline)] bg-input/70 px-2.5 py-1.5">
                                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                                    <span className="font-medium text-app-text">
                                                        {dim.name}
                                                        {showDebugMetrics && (
                                                            <span className="ml-1 font-mono text-[9.5px] text-app-text-tertiary">
                                                                {Math.round((dim.weight || 0) * 100)}%
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className={`font-mono text-[11px] font-semibold tabular-nums ${scoreToneClass(dim.score)}`}>
                                                        {dim.score}
                                                    </span>
                                                </div>
                                                {cleanReason && (
                                                    <div className="mt-0.5 text-[10.5px] leading-4 text-app-text-secondary">
                                                        {cleanReason}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                    {showDebugMetrics && scoreCaps.length > 0 && (
                                        <div className="flex flex-wrap gap-1 pt-0.5">
                                            {scoreCaps.map((cap) => (
                                                <span
                                                    key={cap.id}
                                                    className="rounded-[3px] border border-warning/35 bg-warning/[0.08] px-1.5 py-0.5 font-mono text-[9.5px] text-warning"
                                                >
                                                    {cap.label} ≤ {cap.limit}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ) : engineChecks.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                    {engineChecks.map((chk) => {
                                        const tone = chk.verdict === 'pass'
                                            ? 'border-success/30 text-success'
                                            : chk.verdict === 'fail'
                                                ? 'border-danger/35 text-danger'
                                                : 'border-warning/35 text-warning';
                                        const shortName = chk.id === 'focus' ? '对焦' : chk.id === 'blink' ? '眼态' : chk.id === 'subject' ? '主体' : '曝光';
                                        return (
                                            <span
                                                key={chk.id}
                                                title={humanizeCheckReason(chk.reason, showDebugMetrics)}
                                                className={`rounded-[3px] border bg-input px-1.5 py-0.5 font-mono text-[10px] ${tone}`}
                                            >
                                                {shortName} · {chk.verdict === 'pass' ? '通过' : chk.verdict === 'fail' ? '未过' : '待定'}
                                            </span>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="text-[11px] text-app-text-tertiary">
                                    {isScanning ? '正在分析…' : '暂无质检明细'}
                                </div>
                            )}

                            {/* Only show raw summary line in debug mode (never repeat score breakdown 3 times) */}
                            {showDebugMetrics && (selectedResult?.scoreReason || selectedResult?.reason) && (
                                <div className="rounded-[4px] border border-[color:var(--hairline)] bg-input/40 px-2 py-1.5 font-mono text-[10px] leading-4 text-app-text-tertiary">
                                    {selectedResult.scoreReason || selectedResult.reason}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Quiet keycaps footer */}
                <div className="mt-auto pt-3">
                    <button
                        type="button"
                        onClick={onOpenShortcuts}
                        title="点击查看完整快捷键速查表 (?)"
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 border-t border-[color:var(--hairline)] pt-2.5 text-left text-[10px] text-app-text-tertiary transition-colors duration-hover ease-enter hover:text-app-text-secondary"
                    >
                        <span><kbd className="kbd-cap">{keys.keep}/{keys.review}/{keys.reject}</kbd> 判片</span>
                        <span><kbd className="kbd-cap">1-5</kbd> 星</span>
                        <span><kbd className="kbd-cap">{keyLabel('grid')}</kbd> 网格</span>
                        <span><kbd className="kbd-cap">{keyLabel('faceCycle')}</kbd> 眼部</span>
                        <span><kbd className="kbd-cap">{keyLabel('compare')}</kbd> 对比</span>
                        <span><kbd className="kbd-cap">{keyLabel('shortcuts')}</kbd> 速查</span>
                    </button>
                </div>
            </div>
        </aside>
    );
}

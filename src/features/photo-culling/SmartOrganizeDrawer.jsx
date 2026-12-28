import React, { useEffect, useMemo, useState } from 'react';
import {
    Camera,
    Check,
    ClipboardCheck,
    Clock,
    Crown,
    Edit3,
    GitMerge,
    Layers,
    LockKeyhole,
    RefreshCw,
    RotateCcw,
    ScanFace,
    Sliders,
    Users,
    X,
} from 'lucide-react';
import RightDrawer from '../../shared/motion/RightDrawer';
import { computeFaceCropStyle } from '../../shared/results/cross-frame-faces';
import {
    formatClockTime,
    formatOffsetSeconds,
    suggestCameraOffsetSeconds,
    UNKNOWN_CAMERA_KEY,
} from '../../shared/results/timeline-sync';
import {
    planProtectedTargetAdjustment,
    suggestDeliverablesFromTimeline,
} from '../../shared/results/smart-cull';
import { createDeliverableItem, linkPhotosToDeliverable } from '../../shared/results/deliverables';

const TABS = [
    { key: 'cameras', label: '多机位时间线', icon: Camera },
    { key: 'people', label: '人物与主角', icon: Users },
    { key: 'scenes', label: '场景与配额', icon: Layers },
];

export default function SmartOrganizeDrawer({
    open,
    initialTab = 'cameras',
    onClose,
    photos = [],
    projectCards = [],
    resultsByFile,
    overrides = {},
    photoMeta = {},
    pairIndex = null,
    combineRawJpg = true,
    deliverables = [],
    setDeliverables,
    activePhoto = '',
    getPhotoSrc,
    // Multi-camera
    cameraRoster,
    cameraOffsets = {},
    setCameraOffsets,
    cameraFilter = 'all',
    onChangeCameraFilter,
    isBackfillingCameraMeta = false,
    onBackfillCameraMetadata,
    // People
    personIndex,
    personOverrides = {},
    setPersonOverrides,
    personFilter = 'all',
    onChangePersonFilter,
    // Scenes
    sceneIndex,
    sceneOverrides = {},
    setSceneOverrides,
    sceneFilter = 'all',
    onChangeSceneFilter,
    burstGroups = [],
    // Actions
    onApplySmartAdjust,
    onJumpToPhoto,
    onRescanProject,
    onShowNotice,
    isScanning = false,
}) {
    const [tab, setTab] = useState(initialTab);
    useEffect(() => {
        if (open && initialTab) setTab(initialTab);
    }, [open, initialTab]);
    const [expandedOffsetCamera, setExpandedOffsetCamera] = useState(null);
    const [syncAnchorFile, setSyncAnchorFile] = useState('');
    const [syncTargetFile, setSyncTargetFile] = useState('');
    const [editingPersonId, setEditingPersonId] = useState(null);
    const [editingPersonName, setEditingPersonName] = useState('');
    const [editingSceneId, setEditingSceneId] = useState(null);
    const [editingSceneTitle, setEditingSceneTitle] = useState('');
    const [sceneKindFilter, setSceneKindFilter] = useState('all'); // 'all' | 'group' | 'portrait'
    const [adjustScopeKey, setAdjustScopeKey] = useState('project');
    const [adjustTargetCount, setAdjustTargetCount] = useState(null);
    const [adjustDemoteTo, setAdjustDemoteTo] = useState('review');

    const cameras = cameraRoster?.cameras || [];
    const knownCameraCount = cameraRoster?.knownCameraCount || 0;
    const isMultiCamera = knownCameraCount >= 2;
    const timelineRange = cameraRoster?.timelineRange || null;

    const updateOffset = (cameraKey, nextSeconds) => {
        if (!setCameraOffsets || !cameraKey) return;
        const rounded = Math.round(Number(nextSeconds) || 0);
        setCameraOffsets((prev) => {
            const next = { ...(prev || {}) };
            if (rounded === 0) delete next[cameraKey];
            else next[cameraKey] = rounded;
            return next;
        });
    };

    const syncSuggestion = useMemo(() => {
        if (!syncAnchorFile || !syncTargetFile) return null;
        return suggestCameraOffsetSeconds(
            syncAnchorFile,
            syncTargetFile,
            resultsByFile,
            cameraOffsets,
            cameraRoster?.cameraByFile
        );
    }, [syncAnchorFile, syncTargetFile, resultsByFile, cameraOffsets, cameraRoster?.cameraByFile]);

    const handleApplySyncSuggestion = () => {
        if (!syncSuggestion) return;
        updateOffset(syncSuggestion.targetCamera, syncSuggestion.offsetSeconds);
        onShowNotice?.(
            `已将「${syncSuggestion.targetCamera}」时间偏移对齐至 ${formatOffsetSeconds(syncSuggestion.offsetSeconds)}`
        );
    };

    // Person override helpers
    const commitPersonName = (clusterId) => {
        const clean = editingPersonName.trim();
        setPersonOverrides?.((prev) => {
            const names = { ...(prev?.names || {}) };
            if (clean) names[clusterId] = clean;
            else delete names[clusterId];
            return { ...(prev || {}), names };
        });
        setEditingPersonId(null);
        setEditingPersonName('');
    };

    const toggleProtagonistPin = (cluster) => {
        setPersonOverrides?.((prev) => {
            const pinned = { ...(prev?.pinned || {}) };
            pinned[cluster.id] = !cluster.isProtagonist;
            return { ...(prev || {}), pinned };
        });
    };

    const mergePersonInto = (sourceId, targetId) => {
        if (!sourceId || !targetId || sourceId === targetId) return;
        setPersonOverrides?.((prev) => ({
            ...(prev || {}),
            mergedInto: { ...(prev?.mergedInto || {}), [sourceId]: targetId },
        }));
        if (personFilter === sourceId) onChangePersonFilter?.(targetId);
        onShowNotice?.('已合并两位人物分组');
    };

    // Scene override helpers
    const commitSceneTitle = (sceneId) => {
        const clean = editingSceneTitle.trim();
        setSceneOverrides?.((prev) => {
            const names = { ...(prev?.names || {}) };
            if (clean) names[sceneId] = clean;
            else delete names[sceneId];
            return { ...(prev || {}), names };
        });
        setEditingSceneId(null);
        setEditingSceneTitle('');
    };

    const mergeSceneWithPrevious = (sceneId) => {
        setSceneOverrides?.((prev) => ({
            ...(prev || {}),
            mergedWithPrev: [...new Set([...(prev?.mergedWithPrev || []), sceneId])],
        }));
        if (sceneFilter === sceneId) onChangeSceneFilter?.('all');
        onShowNotice?.('已合并至上一场景');
    };

    const resetSceneOverrides = () => {
        setSceneOverrides?.({ names: {}, mergedWithPrev: [] });
        onShowNotice?.('已恢复自动场景分段');
    };

    // Scene list sub-filter (All / Group >= 3 faces / Portrait 1-2 faces)
    const allSegments = sceneIndex?.segments || [];
    const groupSegmentsCount = useMemo(() => allSegments.filter((s) => (s.maxFaces || 0) >= 3).length, [allSegments]);
    const portraitSegmentsCount = useMemo(() => allSegments.filter((s) => (s.maxFaces || 0) >= 1 && (s.maxFaces || 0) <= 2).length, [allSegments]);
    const filteredSegments = useMemo(() => {
        if (sceneKindFilter === 'group') return allSegments.filter((s) => (s.maxFaces || 0) >= 3);
        if (sceneKindFilter === 'portrait') return allSegments.filter((s) => (s.maxFaces || 0) >= 1 && (s.maxFaces || 0) <= 2);
        return allSegments;
    }, [allSegments, sceneKindFilter]);

    // Deliverable suggestions from timeline/scenes/people
    const deliverableSuggestions = useMemo(
        () => suggestDeliverablesFromTimeline({
            segments: allSegments,
            burstGroups,
            personIndex,
            existingDeliverables: deliverables,
        }),
        [allSegments, burstGroups, personIndex, deliverables]
    );

    const acceptDeliverableSuggestion = (sug) => {
        if (!setDeliverables || !sug) return;
        setDeliverables((prev) => {
            if (sug.action === 'link_existing' && sug.targetDeliverableId) {
                return prev.map((item) => (
                    item.id === sug.targetDeliverableId
                        ? linkPhotosToDeliverable(item, sug.photoFiles)
                        : item
                ));
            }
            const created = createDeliverableItem({
                title: sug.title,
                minCount: sug.minCount,
                requirePrimary: sug.requirePrimary,
                requireBackup: sug.requireBackup,
                teaserPromised: sug.teaserPromised,
                photoFiles: sug.photoFiles,
            });
            return created ? [...prev, created] : prev;
        });
        onShowNotice?.(
            sug.action === 'link_existing'
                ? `已为必交项「${sug.title}」预填 ${sug.photoFiles.length} 张候选照片`
                : `已添加必交项「${sug.title}」（关联 ${sug.photoFiles.length} 张）`
        );
    };

    const acceptAllDeliverableSuggestions = () => {
        if (!setDeliverables || !deliverableSuggestions.length) return;
        setDeliverables((prev) => {
            let next = [...prev];
            for (const sug of deliverableSuggestions) {
                if (sug.action === 'link_existing' && sug.targetDeliverableId) {
                    next = next.map((item) => (
                        item.id === sug.targetDeliverableId
                            ? linkPhotosToDeliverable(item, sug.photoFiles)
                            : item
                    ));
                } else if (!next.some((item) => item.title === sug.title)) {
                    const created = createDeliverableItem({
                        title: sug.title,
                        minCount: sug.minCount,
                        requirePrimary: sug.requirePrimary,
                        requireBackup: sug.requireBackup,
                        teaserPromised: sug.teaserPromised,
                        photoFiles: sug.photoFiles,
                    });
                    if (created) next.push(created);
                }
            }
            return next;
        });
        onShowNotice?.(`已按时间线预填 ${deliverableSuggestions.length} 项必交清单`);
    };

    // Protected Target-Count Adjustment scopes
    const adjustScopes = useMemo(() => {
        const list = [
            { key: 'project', label: `全项目 (${projectCards.length} 张)`, files: projectCards },
        ];
        for (const seg of allSegments) {
            list.push({
                key: `scene:${seg.id}`,
                label: `${seg.title} · ${seg.timeRangeLabel} (${seg.photoCount} 张)`,
                files: seg.files,
            });
        }
        for (const cluster of (personIndex?.clusters || []).slice(0, 8)) {
            list.push({
                key: `person:${cluster.id}`,
                label: `人物 · ${cluster.name} (${cluster.photoCount} 张)`,
                files: cluster.photoFiles,
            });
        }
        for (const cam of cameras) {
            if (cam.cameraKey === UNKNOWN_CAMERA_KEY) continue;
            list.push({
                key: `camera:${cam.cameraKey}`,
                label: `机身 · ${cam.label} (${cam.count} 张)`,
                files: cam.files,
            });
        }
        return list;
    }, [projectCards, allSegments, personIndex?.clusters, cameras]);

    const activeAdjustScope = adjustScopes.find((s) => s.key === adjustScopeKey) || adjustScopes[0];
    const effectiveAdjustTarget = useMemo(() => {
        const baseFiles = activeAdjustScope?.files || [];
        if (adjustTargetCount != null) {
            return Math.max(0, Math.min(baseFiles.length, adjustTargetCount));
        }
        const probe = planProtectedTargetAdjustment({
            scopeFiles: baseFiles,
            targetKeepCount: 0,
            resultsByFile,
            overrides,
            photoMeta,
            deliverables,
            pairByFile: combineRawJpg ? pairIndex?.pairByFile : null,
            demoteTo: adjustDemoteTo,
        });
        return probe.currentKeepCount;
    }, [activeAdjustScope, adjustTargetCount, resultsByFile, overrides, photoMeta, deliverables, combineRawJpg, pairIndex, adjustDemoteTo]);

    const adjustPlan = useMemo(
        () => planProtectedTargetAdjustment({
            scopeFiles: activeAdjustScope?.files || [],
            targetKeepCount: effectiveAdjustTarget,
            resultsByFile,
            overrides,
            photoMeta,
            deliverables,
            pairByFile: combineRawJpg ? pairIndex?.pairByFile : null,
            demoteTo: adjustDemoteTo,
        }),
        [activeAdjustScope, effectiveAdjustTarget, resultsByFile, overrides, photoMeta, deliverables, combineRawJpg, pairIndex, adjustDemoteTo]
    );

    const activeFilterCount = [
        cameraFilter !== 'all',
        personFilter !== 'all',
        sceneFilter !== 'all',
    ].filter(Boolean).length;

    const personClusters = personIndex?.clusters || [];
    const hasPeopleData = Boolean(personIndex?.hasDescriptors && personClusters.length > 0);

    return (
        <RightDrawer
            open={open}
            onClose={onClose}
            title="智能整理"
            ariaLabel="智能整理抽屉"
            width={452}
        >
            <div className="space-y-4">
                {/* 3-Tab Switcher */}
                <div className="grid grid-cols-3 gap-1 rounded-[6px] border border-[color:var(--hairline)] bg-input p-0.5">
                    {TABS.map((item) => {
                        const Icon = item.icon;
                        const active = tab === item.key;
                        return (
                            <button
                                key={item.key}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setTab(item.key)}
                                className={`flex items-center justify-center gap-1.5 rounded-[4px] py-1.5 text-[11px] font-medium transition-colors ${
                                    active
                                        ? 'bg-card-soft text-app-text'
                                        : 'text-app-text-secondary hover:text-app-text'
                                }`}
                            >
                                <Icon className="h-3.5 w-3.5 shrink-0" />
                                <span>{item.label}</span>
                            </button>
                        );
                    })}
                </div>

                {/* Active Filter Banner */}
                {activeFilterCount > 0 && (
                    <div className="flex items-center justify-between gap-2 rounded-[5px] border border-accent/35 bg-accent/[0.08] px-2.5 py-1.5 text-[11px] text-app-text">
                        <span className="truncate">
                            当前筛选：
                            {[
                                cameraFilter !== 'all' ? cameraFilter : null,
                                personFilter === 'protagonists'
                                    ? '仅看主角'
                                    : (personFilter !== 'all' ? (personIndex?.byId?.get?.(personFilter)?.name || '人物') : null),
                                sceneFilter !== 'all' ? (sceneIndex?.byId?.get?.(sceneFilter)?.title || '场景') : null,
                            ].filter(Boolean).join(' · ')}
                        </span>
                        <button
                            type="button"
                            onClick={() => {
                                onChangeCameraFilter?.('all');
                                onChangePersonFilter?.('all');
                                onChangeSceneFilter?.('all');
                            }}
                            className="shrink-0 text-[10.5px] font-medium text-accent hover:underline"
                        >
                            清除
                        </button>
                    </div>
                )}

                {/* ==================== TAB 1: MULTI-CAMERA TIMELINE ==================== */}
                {tab === 'cameras' && (
                    <div className="space-y-4">
                        {knownCameraCount === 0 ? (
                            /* Clean zero-camera empty state (hides useless timeline & offset buttons) */
                            <div className="flex flex-col items-center px-4 py-8 text-center">
                                <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[color:var(--hairline)] bg-input text-app-text-tertiary">
                                    <Camera className="h-4 w-4" strokeWidth={1.6} />
                                </div>
                                <div className="mt-3 text-[13px] font-medium text-app-text">
                                    未读取到机身与拍摄时间
                                </div>
                                <p className="mt-1 max-w-[300px] text-[11.5px] leading-5 text-app-text-secondary">
                                    补读原片 EXIF 后，可按多机位自动对齐并同步拍摄时间线。
                                </p>
                                {onBackfillCameraMetadata && (
                                    <button
                                        type="button"
                                        disabled={isBackfillingCameraMeta || !photos.length}
                                        onClick={onBackfillCameraMetadata}
                                        className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-accent/45 bg-accent/10 px-3.5 text-xs font-medium text-accent transition-colors hover:bg-accent/15 disabled:opacity-45"
                                    >
                                        <RefreshCw className={`h-3.5 w-3.5 ${isBackfillingCameraMeta ? 'animate-spin' : ''}`} />
                                        <span>{isBackfillingCameraMeta ? '正在补读 EXIF…' : '补读原片 EXIF'}</span>
                                    </button>
                                )}
                            </div>
                        ) : (
                            <>
                                <div className="flex items-center justify-between gap-2">
                                    <div className="text-[11px] text-app-text-secondary">
                                        已识别 <span className="font-mono text-app-text">{knownCameraCount}</span> 台机身
                                        {cameraRoster?.activeOffsetCount > 0 && (
                                            <span className="ml-1.5 text-accent">
                                                · {cameraRoster.activeOffsetCount} 台已校准时钟
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        {onBackfillCameraMetadata && (
                                            <button
                                                type="button"
                                                disabled={isBackfillingCameraMeta || !photos.length}
                                                onClick={onBackfillCameraMetadata}
                                                className="btn-secondary h-6 px-2 text-[10.5px]"
                                                title="重新读取原片的机身型号与拍摄时间"
                                            >
                                                <RefreshCw className={`h-3 w-3 ${isBackfillingCameraMeta ? 'animate-spin' : ''}`} />
                                                <span>{isBackfillingCameraMeta ? '读取中…' : '补读 EXIF'}</span>
                                            </button>
                                        )}
                                        {isMultiCamera && cameraRoster?.activeOffsetCount > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => setCameraOffsets?.({})}
                                                className="btn-secondary h-6 px-2 text-[10.5px]"
                                            >
                                                <RotateCcw className="h-3 w-3" />
                                                <span>偏移归零</span>
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* Multi-track mini timeline (only meaningful with >= 2 cameras) */}
                                {isMultiCamera && timelineRange && (
                                    <div className="border-y border-[color:var(--hairline)] py-3">
                                        <div className="mb-2 flex items-center justify-between font-mono text-[10px] text-app-text-tertiary">
                                            <span>统一时间线 · {formatClockTime(timelineRange.minMs)}</span>
                                            <span>{formatClockTime(timelineRange.maxMs)}</span>
                                        </div>
                                        <div className="space-y-2">
                                            {cameras.map((cam) => {
                                                const span = Math.max(1, timelineRange.maxMs - timelineRange.minMs);
                                                const leftPct = cam.adjustedMinTimeMs != null
                                                    ? Math.max(0, Math.min(96, ((cam.adjustedMinTimeMs - timelineRange.minMs) / span) * 100))
                                                    : 0;
                                                const widthPct = cam.adjustedMinTimeMs != null && cam.adjustedMaxTimeMs != null
                                                    ? Math.max(4, Math.min(100 - leftPct, ((cam.adjustedMaxTimeMs - cam.adjustedMinTimeMs) / span) * 100))
                                                    : 100;
                                                return (
                                                    <div key={cam.cameraKey} className="space-y-1">
                                                        <div className="flex items-center justify-between text-[10.5px]">
                                                            <span className="truncate text-app-text-secondary">{cam.label}</span>
                                                            <span className="font-mono text-[10px] text-app-text-tertiary">
                                                                {cam.offsetSeconds !== 0 ? formatOffsetSeconds(cam.offsetSeconds) : `${cam.count} 张`}
                                                            </span>
                                                        </div>
                                                        <div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/[0.06]">
                                                            <div
                                                                className={`absolute top-0 h-full rounded-full ${
                                                                    cameraFilter === cam.cameraKey
                                                                        ? 'bg-accent'
                                                                        : cam.cameraKey === UNKNOWN_CAMERA_KEY
                                                                            ? 'bg-app-text-tertiary/40'
                                                                            : 'bg-success/75'
                                                                }`}
                                                                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                                                            />
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                {/* Borderless hairline camera list */}
                                <div className="divide-y divide-[color:var(--hairline)] border-y border-[color:var(--hairline)]">
                                    {cameras.map((cam) => {
                                        const isFiltered = cameraFilter === cam.cameraKey;
                                        const showOffsetControls = isMultiCamera && (expandedOffsetCamera === cam.cameraKey || cam.offsetSeconds !== 0);
                                        return (
                                            <div
                                                key={cam.cameraKey}
                                                className={`relative py-2.5 transition-colors ${
                                                    isFiltered ? 'bg-accent/[0.06] pl-2.5 pr-1' : 'px-1 hover:bg-card-soft/35'
                                                }`}
                                            >
                                                {isFiltered && (
                                                    <span className="absolute bottom-2 left-0 top-2 w-[2px] rounded-full bg-accent" />
                                                )}
                                                <div className="flex items-center justify-between gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => onChangeCameraFilter?.(isFiltered ? 'all' : cam.cameraKey)}
                                                        className="min-w-0 flex-1 text-left"
                                                    >
                                                        <div className="flex items-center gap-2">
                                                            <span className="truncate text-xs font-medium text-app-text">{cam.label}</span>
                                                            <span className="font-mono text-[10.5px] tabular-nums text-app-text-tertiary">
                                                                {cam.count} 张
                                                            </span>
                                                            {cam.offsetSeconds !== 0 && (
                                                                <span className="font-mono text-[10px] text-accent">
                                                                    {formatOffsetSeconds(cam.offsetSeconds)}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[10px] text-app-text-tertiary">
                                                            <span>
                                                                {formatClockTime(cam.adjustedMinTimeMs)} – {formatClockTime(cam.adjustedMaxTimeMs)}
                                                            </span>
                                                            {cam.lenses.length > 0 && (
                                                                <span className="truncate">{cam.lenses.slice(0, 2).join(' / ')}</span>
                                                            )}
                                                        </div>
                                                    </button>

                                                    {isMultiCamera && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setExpandedOffsetCamera((prev) => (prev === cam.cameraKey ? null : cam.cameraKey))}
                                                            className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-[4px] px-2 text-[10.5px] transition-colors ${
                                                                showOffsetControls
                                                                    ? 'bg-card-soft text-app-text'
                                                                    : 'text-app-text-tertiary hover:bg-card-soft hover:text-app-text'
                                                            }`}
                                                        >
                                                            <Clock className="h-3 w-3" />
                                                            <span>校准时间</span>
                                                        </button>
                                                    )}
                                                </div>

                                                {/* Clock offset adjuster (only for >= 2 cameras, collapsed until toggled) */}
                                                {showOffsetControls && (
                                                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pt-1.5">
                                                        <span className="font-mono text-[10.5px] text-app-text-secondary">
                                                            偏移 {formatOffsetSeconds(cam.offsetSeconds)}
                                                        </span>
                                                        <div className="flex items-center gap-1 font-mono text-[10px]">
                                                            {[-60, -1, 1, 60].map((delta) => (
                                                                <button
                                                                    key={delta}
                                                                    type="button"
                                                                    onClick={() => updateOffset(cam.cameraKey, cam.offsetSeconds + delta)}
                                                                    className="rounded-[4px] border border-[color:var(--hairline)] bg-input px-1.5 py-0.5 text-app-text-secondary hover:border-[color:var(--hairline-hover)] hover:text-app-text"
                                                                >
                                                                    {delta > 0 ? `+${delta}s` : `${delta}s`}
                                                                </button>
                                                            ))}
                                                            <input
                                                                type="number"
                                                                aria-label={`${cam.label} 时间偏移秒数`}
                                                                value={cam.offsetSeconds}
                                                                onChange={(e) => updateOffset(cam.cameraKey, e.target.value)}
                                                                className="input-field h-6 w-[60px] px-1.5 text-right font-mono text-[10.5px]"
                                                                title="输入偏移秒数（正数推后，负数提前）"
                                                            />
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>

                                {!isMultiCamera && (
                                    <div className="text-[11px] text-app-text-tertiary">
                                        当前为单机拍摄，无需跨机身时间校准；导入多台相机素材后将自动开启时间线同步。
                                    </div>
                                )}

                                {/* Reference frame one-click clock sync (>= 2 cameras only) */}
                                {isMultiCamera && (
                                    <div className="space-y-2.5 pt-1">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[11.5px] font-medium text-app-text">参考帧一键对齐时钟</span>
                                            <span className="text-[10px] text-app-text-tertiary">选两台机身拍到同一瞬间的照片</span>
                                        </div>
                                        <div className="space-y-2">
                                            <label className="block space-y-1">
                                                <span className="text-[10.5px] text-app-text-tertiary">基准机身参考帧</span>
                                                <div className="flex items-center gap-1.5">
                                                    <select
                                                        className="input-field h-7 flex-1 text-[11px]"
                                                        value={syncAnchorFile}
                                                        onChange={(e) => setSyncAnchorFile(e.target.value)}
                                                    >
                                                        <option value="">选择基准照片…</option>
                                                        {projectCards.slice(0, 300).map((f) => (
                                                            <option key={f} value={f}>
                                                                [{cameraRoster?.cameraByFile?.get(f) || '未知'}] {f}
                                                            </option>
                                                        ))}
                                                    </select>
                                                    {activePhoto && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setSyncAnchorFile(activePhoto)}
                                                            className="btn-secondary h-7 shrink-0 px-2 text-[10px]"
                                                        >
                                                            用当前帧
                                                        </button>
                                                    )}
                                                </div>
                                            </label>
                                            <label className="block space-y-1">
                                                <span className="text-[10.5px] text-app-text-tertiary">待校准机身对应帧</span>
                                                <div className="flex items-center gap-1.5">
                                                    <select
                                                        className="input-field h-7 flex-1 text-[11px]"
                                                        value={syncTargetFile}
                                                        onChange={(e) => setSyncTargetFile(e.target.value)}
                                                    >
                                                        <option value="">选择对应照片…</option>
                                                        {projectCards.slice(0, 300).map((f) => (
                                                            <option key={f} value={f}>
                                                                [{cameraRoster?.cameraByFile?.get(f) || '未知'}] {f}
                                                            </option>
                                                        ))}
                                                    </select>
                                                    {activePhoto && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setSyncTargetFile(activePhoto)}
                                                            className="btn-secondary h-7 shrink-0 px-2 text-[10px]"
                                                        >
                                                            用当前帧
                                                        </button>
                                                    )}
                                                </div>
                                            </label>
                                        </div>
                                        {syncSuggestion ? (
                                            <div className="flex items-center justify-between gap-2 rounded-[5px] border border-accent/35 bg-accent/[0.08] px-2.5 py-1.5 text-[11px]">
                                                <span className="text-app-text">
                                                    「{syncSuggestion.targetCamera}」需偏移{' '}
                                                    <span className="font-mono font-semibold text-accent">
                                                        {formatOffsetSeconds(syncSuggestion.offsetSeconds)}
                                                    </span>
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={handleApplySyncSuggestion}
                                                    className="rounded-[4px] border border-accent/50 bg-accent/15 px-2.5 py-0.5 text-[10.5px] font-medium text-accent hover:bg-accent/25"
                                                >
                                                    应用对齐
                                                </button>
                                            </div>
                                        ) : (syncAnchorFile && syncTargetFile) ? (
                                            <div className="text-[10.5px] text-warning">
                                                请选择两台不同机身、且均含有效拍摄时间的照片。
                                            </div>
                                        ) : null}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                )}

                {/* ==================== TAB 2: PEOPLE & PROTAGONISTS ==================== */}
                {tab === 'people' && (
                    <div className="space-y-3">
                        {!hasPeopleData ? (
                            /* Clean photographer-first empty state (no zero-count header, no ML jargon, no glaring white Sparkles CTA) */
                            <div className="flex flex-col items-center px-4 py-8 text-center">
                                <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[color:var(--hairline)] bg-input text-app-text-tertiary">
                                    <ScanFace className="h-4 w-4" strokeWidth={1.6} />
                                </div>
                                <div className="mt-3 text-[13px] font-medium text-app-text">
                                    尚未建立人物分组
                                </div>
                                <p className="mt-1 max-w-[300px] text-[11.5px] leading-5 text-app-text-secondary">
                                    扫描当前项目人脸，自动归类主角与高频人物（保留所有现有标记与星级）。
                                </p>
                                {onRescanProject && (
                                    <button
                                        type="button"
                                        disabled={isScanning}
                                        onClick={() => {
                                            onClose?.();
                                            onRescanProject();
                                        }}
                                        className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-accent/45 bg-accent/10 px-3.5 text-xs font-medium text-accent transition-colors hover:bg-accent/15 disabled:opacity-45"
                                    >
                                        <ScanFace className="h-3.5 w-3.5" />
                                        <span>{isScanning ? '正在扫描…' : '扫描人脸并建立人物分组'}</span>
                                    </button>
                                )}
                            </div>
                        ) : (
                            <>
                                <div className="flex items-center justify-between gap-2">
                                    <div className="text-[11px] text-app-text-secondary">
                                        共 <span className="font-mono text-app-text">{personClusters.length}</span> 位人物
                                        {(personIndex?.protagonistIds?.length || 0) > 0 && (
                                            <> · 主角 <span className="font-mono text-accent">{personIndex.protagonistIds.length}</span> 位</>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        {(personIndex?.protagonistIds?.length || 0) > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => onChangePersonFilter?.(personFilter === 'protagonists' ? 'all' : 'protagonists')}
                                                className={`h-6 rounded-[4px] border px-2 text-[10.5px] font-medium transition-colors ${
                                                    personFilter === 'protagonists'
                                                        ? 'border-accent/55 bg-accent/12 text-accent'
                                                        : 'border-[color:var(--hairline)] bg-input text-app-text-secondary hover:border-[color:var(--hairline-hover)] hover:text-app-text'
                                                }`}
                                            >
                                                <span className="inline-flex items-center gap-1">
                                                    <Crown className="h-3 w-3" />
                                                    {personFilter === 'protagonists' ? '取消仅看主角' : '仅看主角'}
                                                </span>
                                            </button>
                                        )}
                                        {(Object.keys(personOverrides?.mergedInto || {}).length > 0 || Object.keys(personOverrides?.pinned || {}).length > 0) && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setPersonOverrides?.({ names: {}, pinned: {}, mergedInto: {}, excludedFaces: [] });
                                                    onChangePersonFilter?.('all');
                                                }}
                                                className="text-[10.5px] text-app-text-tertiary hover:text-app-text"
                                            >
                                                重置
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="divide-y divide-[color:var(--hairline)] border-y border-[color:var(--hairline)]">
                                    {personClusters.map((cluster) => {
                                        const repResult = resultsByFile?.get?.(cluster.representative.fileName);
                                        const repSrc = getPhotoSrc?.(cluster.representative.fileName, repResult);
                                        const cropStyle = repSrc && cluster.representative.box
                                            ? computeFaceCropStyle(repSrc, cluster.representative.box, 1.55, {
                                                imageSize: repResult?.imageSize,
                                                containerAspect: 1,
                                            })
                                            : null;
                                        const isFiltered = personFilter === cluster.id;
                                        const isEditing = editingPersonId === cluster.id;
                                        const otherClusters = personClusters.filter((c) => c.id !== cluster.id);

                                        return (
                                            <div
                                                key={cluster.id}
                                                onClick={() => {
                                                    if (!isEditing) onChangePersonFilter?.(isFiltered ? 'all' : cluster.id);
                                                }}
                                                className={`group relative flex cursor-pointer items-center gap-3 py-2.5 transition-colors ${
                                                    isFiltered
                                                        ? 'bg-accent/[0.07] pl-2.5 pr-1'
                                                        : 'px-1 hover:bg-card-soft/40'
                                                }`}
                                            >
                                                {isFiltered && (
                                                    <span className="absolute bottom-2 left-0 top-2 w-[2px] rounded-full bg-accent" />
                                                )}

                                                {/* Face thumbnail */}
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onJumpToPhoto?.(cluster.representative.fileName);
                                                    }}
                                                    title="定位代表照片"
                                                    className="relative h-10 w-10 shrink-0 overflow-hidden rounded-[6px] border border-[color:var(--hairline)] bg-stage"
                                                >
                                                    {cropStyle ? (
                                                        <div aria-label={cluster.name} className="h-full w-full" style={cropStyle} />
                                                    ) : repSrc ? (
                                                        <img src={repSrc} alt={cluster.name} className="h-full w-full object-cover" />
                                                    ) : null}
                                                    {cluster.isProtagonist && (
                                                        <span className="absolute bottom-0.5 right-0.5 rounded-[2px] bg-accent/90 p-0.5 text-page">
                                                            <Crown className="h-2.5 w-2.5" />
                                                        </span>
                                                    )}
                                                </button>

                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-1.5">
                                                        {isEditing ? (
                                                            <form
                                                                className="flex flex-1 items-center gap-1"
                                                                onClick={(e) => e.stopPropagation()}
                                                                onSubmit={(e) => {
                                                                    e.preventDefault();
                                                                    commitPersonName(cluster.id);
                                                                }}
                                                            >
                                                                <input
                                                                    type="text"
                                                                    autoFocus
                                                                    value={editingPersonName}
                                                                    onChange={(e) => setEditingPersonName(e.target.value)}
                                                                    placeholder="如：新娘 / 新郎 / 主讲人"
                                                                    className="input-field h-6 flex-1 px-1.5 text-[11px]"
                                                                />
                                                                <button type="submit" className="icon-button h-6 w-6 text-success">
                                                                    <Check className="h-3 w-3" />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setEditingPersonId(null)}
                                                                    className="icon-button h-6 w-6"
                                                                >
                                                                    <X className="h-3 w-3" />
                                                                </button>
                                                            </form>
                                                        ) : (
                                                            <>
                                                                <span className="truncate text-xs font-medium text-app-text">
                                                                    {cluster.name}
                                                                </span>
                                                                {cluster.isProtagonist && (
                                                                    <span className="text-[10px] font-medium text-accent">
                                                                        主角
                                                                    </span>
                                                                )}
                                                            </>
                                                        )}
                                                    </div>
                                                    <div className="mt-1 flex items-center gap-2.5 font-mono text-[10.5px] tabular-nums text-app-text-secondary">
                                                        <span className="text-app-text-tertiary">{cluster.photoCount} 张</span>
                                                        <span className="inline-flex items-center gap-1" title={`保留 ${cluster.keepCount}`}>
                                                            <span className="h-1 w-1 rounded-full bg-success" />
                                                            {cluster.keepCount}
                                                        </span>
                                                        {cluster.reviewCount > 0 && (
                                                            <span className="inline-flex items-center gap-1" title={`待定 ${cluster.reviewCount}`}>
                                                                <span className="h-1 w-1 rounded-full bg-warning" />
                                                                {cluster.reviewCount}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Hover-revealed secondary actions */}
                                                {!isEditing && (
                                                    <div
                                                        className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <button
                                                            type="button"
                                                            title="重命名人物"
                                                            onClick={() => {
                                                                setEditingPersonId(cluster.id);
                                                                setEditingPersonName(cluster.hasCustomName ? cluster.name : '');
                                                            }}
                                                            className="flex h-6 w-6 items-center justify-center rounded-[4px] text-app-text-tertiary hover:bg-card-soft hover:text-app-text"
                                                        >
                                                            <Edit3 className="h-3 w-3" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleProtagonistPin(cluster)}
                                                            title={cluster.isProtagonist ? '取消主角标记' : '标记为主角'}
                                                            className={`flex h-6 w-6 items-center justify-center rounded-[4px] hover:bg-card-soft ${
                                                                cluster.isProtagonist ? 'text-accent' : 'text-app-text-tertiary hover:text-app-text'
                                                            }`}
                                                        >
                                                            <Crown className="h-3 w-3" />
                                                        </button>
                                                        {otherClusters.length > 0 && (
                                                            <select
                                                                aria-label={`合并 ${cluster.name} 到其他人物`}
                                                                value=""
                                                                onChange={(e) => {
                                                                    if (e.target.value) mergePersonInto(cluster.id, e.target.value);
                                                                }}
                                                                className="h-6 max-w-[64px] rounded-[4px] border border-[color:var(--hairline)] bg-input px-1 text-[10px] text-app-text-secondary"
                                                            >
                                                                <option value="">合并…</option>
                                                                {otherClusters.slice(0, 12).map((target) => (
                                                                    <option key={target.id} value={target.id}>
                                                                        → {target.name}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </>
                        )}
                    </div>
                )}

                {/* ==================== TAB 3: SCENES, PRE-FILL & PROTECTED QUOTA ==================== */}
                {tab === 'scenes' && (
                    <div className="space-y-5">
                        {/* 1. Compact bounded Scene Segments list (whole-row click to filter, hover icons, max ~5 rows) */}
                        <section>
                            <div className="mb-2 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <span className="text-[11.5px] font-medium text-app-text">
                                        自动场景分段
                                    </span>
                                    <span className="font-mono text-[10.5px] tabular-nums text-app-text-tertiary">
                                        {allSegments.length} 段
                                    </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                    {(groupSegmentsCount > 0 || portraitSegmentsCount > 0) && (
                                        <div className="flex items-center rounded-[4px] border border-[color:var(--hairline)] bg-input p-0.5 text-[10px]">
                                            {[
                                                ['all', '全部'],
                                                ...(groupSegmentsCount > 0 ? [['group', '合影']] : []),
                                                ...(portraitSegmentsCount > 0 ? [['portrait', '特写']] : []),
                                            ].map(([k, label]) => (
                                                <button
                                                    key={k}
                                                    type="button"
                                                    aria-pressed={sceneKindFilter === k}
                                                    onClick={() => setSceneKindFilter(k)}
                                                    className={`h-[18px] rounded-[3px] px-1.5 font-medium transition-colors ${
                                                        sceneKindFilter === k
                                                            ? 'bg-card-soft text-app-text'
                                                            : 'text-app-text-tertiary hover:text-app-text'
                                                    }`}
                                                >
                                                    {label}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                    {((sceneOverrides?.mergedWithPrev?.length || 0) > 0 || Object.keys(sceneOverrides?.names || {}).length > 0) && (
                                        <button
                                            type="button"
                                            onClick={resetSceneOverrides}
                                            className="text-[10.5px] text-app-text-tertiary hover:text-app-text"
                                        >
                                            重置
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div className="max-h-[212px] divide-y divide-[color:var(--hairline)] overflow-y-auto border-y border-[color:var(--hairline)] pr-0.5">
                                {filteredSegments.map((seg, idx) => {
                                    const isFiltered = sceneFilter === seg.id;
                                    const isEditing = editingSceneId === seg.id;
                                    const globalIndex = allSegments.findIndex((s) => s.id === seg.id);
                                    return (
                                        <div
                                            key={seg.id}
                                            onClick={() => {
                                                if (!isEditing) onChangeSceneFilter?.(isFiltered ? 'all' : seg.id);
                                            }}
                                            className={`group relative flex cursor-pointer items-center justify-between gap-2 py-2 transition-colors ${
                                                isFiltered
                                                    ? 'bg-accent/[0.08] pl-2.5 pr-1'
                                                    : 'px-1 hover:bg-card-soft/45'
                                            }`}
                                        >
                                            {isFiltered && (
                                                <span className="absolute bottom-1.5 left-0 top-1.5 w-[2px] rounded-full bg-accent" />
                                            )}

                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-2">
                                                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-app-text-tertiary">
                                                        {seg.timeRangeLabel}
                                                    </span>
                                                    {isEditing ? (
                                                        <form
                                                            className="flex flex-1 items-center gap-1"
                                                            onClick={(e) => e.stopPropagation()}
                                                            onSubmit={(e) => {
                                                                e.preventDefault();
                                                                commitSceneTitle(seg.id);
                                                            }}
                                                        >
                                                            <input
                                                                type="text"
                                                                autoFocus
                                                                value={editingSceneTitle}
                                                                onChange={(e) => setEditingSceneTitle(e.target.value)}
                                                                className="input-field h-5 flex-1 px-1.5 text-[11px]"
                                                            />
                                                            <button type="submit" className="text-success">
                                                                <Check className="h-3 w-3" />
                                                            </button>
                                                        </form>
                                                    ) : (
                                                        <span className={`truncate text-xs font-medium ${isFiltered ? 'text-accent' : 'text-app-text'}`}>
                                                            {seg.title}
                                                        </span>
                                                    )}
                                                </div>

                                                {/* Unified darkroom tabular dot metrics */}
                                                <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] tabular-nums text-app-text-secondary">
                                                    <span className="text-app-text-tertiary">{seg.photoCount} 张</span>
                                                    <span className="opacity-35">·</span>
                                                    <span className="inline-flex items-center gap-1" title={`保留 ${seg.keepCount}`}>
                                                        <span className="h-1 w-1 rounded-full bg-success" />
                                                        {seg.keepCount}
                                                    </span>
                                                    {seg.reviewCount > 0 && (
                                                        <span className="inline-flex items-center gap-1" title={`待定 ${seg.reviewCount}`}>
                                                            <span className="h-1 w-1 rounded-full bg-warning" />
                                                            {seg.reviewCount}
                                                        </span>
                                                    )}
                                                    {seg.maxFaces > 0 && (
                                                        <>
                                                            <span className="opacity-35">·</span>
                                                            <span className="text-app-text-tertiary">{seg.maxFaces} 人</span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Hover-only minimal action icons */}
                                            {!isEditing && (
                                                <div
                                                    className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    <button
                                                        type="button"
                                                        title="重命名场景"
                                                        aria-label={`重命名 ${seg.title}`}
                                                        onClick={() => {
                                                            setEditingSceneId(seg.id);
                                                            setEditingSceneTitle(seg.title);
                                                        }}
                                                        className="flex h-6 w-6 items-center justify-center rounded-[4px] text-app-text-tertiary hover:bg-card-soft hover:text-app-text"
                                                    >
                                                        <Edit3 className="h-3 w-3" />
                                                    </button>
                                                    {globalIndex > 0 && (
                                                        <button
                                                            type="button"
                                                            title="合并至上一场景"
                                                            aria-label={`合并 ${seg.title} 至上一场景`}
                                                            onClick={() => mergeSceneWithPrevious(seg.id)}
                                                            className="flex h-6 w-6 items-center justify-center rounded-[4px] text-app-text-tertiary hover:bg-card-soft hover:text-app-text"
                                                        >
                                                            <GitMerge className="h-3 w-3" />
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </section>

                        {/* 2. Smart deliverable pre-fill (borderless hairline rows, zero repetitive orange '新建' badges) */}
                        {setDeliverables && (
                            <section>
                                <div className="mb-2 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-app-text">
                                        <ClipboardCheck className="h-3.5 w-3.5 text-app-text-secondary" />
                                        <span>按时间线预填必交项</span>
                                    </div>
                                    {deliverableSuggestions.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={acceptAllDeliverableSuggestions}
                                            className="rounded-[5px] border border-accent/45 bg-accent/10 px-2 py-0.5 text-[10.5px] font-medium text-accent transition-colors hover:bg-accent/18"
                                        >
                                            全部采纳 ({deliverableSuggestions.length})
                                        </button>
                                    )}
                                </div>

                                {deliverableSuggestions.length === 0 ? (
                                    <div className="border-y border-[color:var(--hairline)] py-3 text-[11px] text-app-text-tertiary">
                                        当前时间线与必交清单已对齐，暂无新的预填建议。
                                    </div>
                                ) : (
                                    <div className="divide-y divide-[color:var(--hairline)] border-y border-[color:var(--hairline)]">
                                        {deliverableSuggestions.map((sug) => (
                                            <div
                                                key={sug.id}
                                                className="flex items-center justify-between gap-3 px-1 py-2 transition-colors hover:bg-card-soft/35"
                                            >
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-app-text">
                                                        <span className="truncate">{sug.title}</span>
                                                        {sug.action === 'link_existing' && (
                                                            <span className="shrink-0 text-[10px] font-normal text-app-text-tertiary">
                                                                补关联
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="mt-0.5 truncate text-[10.5px] text-app-text-tertiary">
                                                        {sug.reason} · 最少 {sug.minCount} 张
                                                    </div>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => acceptDeliverableSuggestion(sug)}
                                                    className="shrink-0 rounded-[4px] px-2 py-1 text-[11px] font-medium text-app-text-secondary transition-colors hover:bg-card-soft hover:text-accent"
                                                >
                                                    采纳
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </section>
                        )}

                        {/* 3. Protected Target-Count Adjustment */}
                        <section className="space-y-3 border-t border-[color:var(--hairline)] pt-4">
                            <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-app-text">
                                <Sliders className="h-3.5 w-3.5 text-app-text-secondary" />
                                <span>按范围微调保留张数</span>
                            </div>

                            <div className="space-y-2.5">
                                <label className="block space-y-1">
                                    <span className="text-[10.5px] text-app-text-tertiary">调整范围</span>
                                    <select
                                        className="input-field h-7 w-full border-[color:var(--hairline)] text-[11px]"
                                        value={adjustScopeKey}
                                        onChange={(e) => {
                                            setAdjustScopeKey(e.target.value);
                                            setAdjustTargetCount(null);
                                        }}
                                    >
                                        {adjustScopes.map((s) => (
                                            <option key={s.key} value={s.key}>{s.label}</option>
                                        ))}
                                    </select>
                                </label>

                                <div className="space-y-1">
                                    <div className="flex items-center justify-between text-[11px]">
                                        <span className="text-app-text-secondary">
                                            当前保留 <span className="font-mono text-app-text">{adjustPlan.currentKeepCount}</span> / {adjustPlan.scopeCount} 张
                                        </span>
                                        <span className="font-mono text-accent">
                                            目标 {effectiveAdjustTarget} 张
                                        </span>
                                    </div>
                                    <input
                                        type="range"
                                        aria-label="目标保留张数"
                                        min={0}
                                        max={Math.max(1, adjustPlan.scopeCount)}
                                        value={effectiveAdjustTarget}
                                        onChange={(e) => setAdjustTargetCount(Number(e.target.value))}
                                        className="w-full accent-[#CEA058]"
                                    />
                                </div>

                                <div className="flex items-center justify-between text-[10.5px] text-app-text-secondary">
                                    <span>超出张数调整为</span>
                                    <div className="flex items-center rounded-[4px] border border-[color:var(--hairline)] bg-input p-0.5">
                                        {[
                                            { key: 'review', label: '待定' },
                                            { key: 'reject', label: '淘汰' },
                                        ].map((opt) => (
                                            <button
                                                key={opt.key}
                                                type="button"
                                                onClick={() => setAdjustDemoteTo(opt.key)}
                                                className={`h-5 rounded-[3px] px-2 text-[10px] font-medium transition-colors ${
                                                    adjustDemoteTo === opt.key
                                                        ? 'bg-card-soft text-app-text'
                                                        : 'text-app-text-tertiary hover:text-app-text'
                                                }`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="space-y-0.5 rounded-[5px] bg-input/70 px-2.5 py-2 text-[10.5px]">
                                    <div className="flex items-center gap-1.5 text-app-text-secondary">
                                        <LockKeyhole className="h-3 w-3 shrink-0 text-app-text-tertiary" />
                                        <span>
                                            底线保护 <strong className="font-mono text-app-text">{adjustPlan.protectedFloorCount}</strong> 张
                                            （人工 {adjustPlan.protectedManualCount} · 主选 {adjustPlan.protectedPrimaryCount} · 必交 {adjustPlan.protectedDeliverableCount}）
                                        </span>
                                    </div>
                                    <div className={adjustPlan.clampedByProtection ? 'text-warning' : 'text-app-text-tertiary'}>
                                        {adjustPlan.summaryText}
                                    </div>
                                </div>

                                <button
                                    type="button"
                                    disabled={!adjustPlan.changedFiles.length}
                                    onClick={() => {
                                        onApplySmartAdjust?.(adjustPlan);
                                        setAdjustTargetCount(null);
                                    }}
                                    className="btn-secondary h-8 w-full justify-center text-xs disabled:opacity-40"
                                >
                                    应用张数调整（{adjustPlan.changedFiles.length} 张变更 · 可撤销）
                                </button>
                            </div>
                        </section>
                    </div>
                )}
            </div>
        </RightDrawer>
    );
}

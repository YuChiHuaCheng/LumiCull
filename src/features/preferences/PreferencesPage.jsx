import React, { useEffect, useState } from 'react';
import appIcon from '../../assets/app-icon.png';
import {
    AlertTriangle,
    CheckCircle2,
    Download,
    ExternalLink,
    FolderOpen,
    RefreshCw,
    RotateCcw,
    Trash2,
    X,
} from 'lucide-react';
import { Bridge } from '../../shared/bridge/electron-bridge';
import PageToast from '../../shared/motion/PageToast';
import {
    PRESET_LIST,
    SHORTCUT_GROUPS,
    applyKeyRebind,
    detectPlatform,
    formatBindingText,
    formatBindingTokens,
    getActionLabel,
    normalizePlatform,
    recordBindingFromEvent,
    resetActionBinding,
    resetPlatformBindings,
    resolveKeybindings,
} from '../../shared/shortcuts/keybindings';

function SettingsGroup({ title, action = null, children }) {
    return (
        <section>
            <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
                <h2 className="text-[11px] font-medium tracking-[0.04em] text-app-text-tertiary">
                    {title}
                </h2>
                {action}
            </div>
            <div className="overflow-hidden rounded-[8px] border border-[color:var(--hairline)] bg-card divide-y divide-[color:var(--hairline)]">
                {children}
            </div>
        </section>
    );
}

function SettingRow({ title, description, children }) {
    return (
        <div className="flex items-center justify-between gap-6 px-4 py-3">
            <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-medium text-app-text">{title}</div>
                {description ? (
                    <div className="mt-0.5 text-[11px] leading-4 text-app-text-secondary">{description}</div>
                ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">{children}</div>
        </div>
    );
}

function SettingToggleRow({ title, description, checked, onChange }) {
    return (
        <SettingRow title={title} description={description}>
            <button
                type="button"
                aria-label={title}
                aria-pressed={checked}
                className={`switch ${checked ? 'switch-on' : ''}`}
                onClick={() => onChange(!checked)}
            >
                <span />
            </button>
        </SettingRow>
    );
}

function PhysicalKeycaps({ binding, platform, active = false }) {
    const tokens = formatBindingTokens(binding, platform);
    return (
        <span className="inline-flex items-center gap-1">
            {tokens.map((tok, idx) => (
                <kbd
                    key={`${tok}-${idx}`}
                    className={`inline-flex h-[26px] min-w-[26px] items-center justify-center rounded-[5px] border px-1.5 font-mono text-[11px] font-medium leading-none transition-colors ${
                        active
                            ? 'border-accent/55 bg-accent/12 text-accent shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_1px_0_rgba(0,0,0,0.4)]'
                            : 'border-[color:var(--hairline-hover)] bg-input text-app-text shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_1px_0_rgba(0,0,0,0.45)]'
                    }`}
                >
                    {tok}
                </kbd>
            ))}
        </span>
    );
}

function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${bytes} B`;
}

function formatCheckTime(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function formatReleaseDate(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

export default function PreferencesPage({
    preferences,
    runtimeStatus,
    updateState = null,
    storageInfo,
    onChangeGeneralPreference,
    onChangeStoragePreference,
    onRestoreDefaults,
    pageToast = null,
    onDismissToast,
}) {
    const [activeTab, setActiveTab] = useState('general'); // 'general' | 'shortcuts' | 'about'
    const [localToast, setLocalToast] = useState(null);
    const [recordingActionId, setRecordingActionId] = useState(null);
    const general = preferences.general || {};
    const storage = preferences.storage || {};
    const scheme = general.shortcutScheme || 'lightroom';

    // Automatically match host OS (no awkward macOS/Windows toggle in a native desktop app)
    const activePlatform = normalizePlatform(detectPlatform());
    const customKeybindings = general.customKeybindings || { mac: {}, win: {} };

    const { base, bindings, editable, customCount, isCustomized } = resolveKeybindings(
        scheme,
        activePlatform,
        customKeybindings
    );

    const exportStrategy = storage.defaultExportStrategy === 'default' ? 'default' : 'manual';
    const defaultExportDir = storage.defaultExportDir || '';

    const pushToast = (text, tone = 'info') => {
        if (!text) { setLocalToast(null); return; }
        setLocalToast({ id: `${Date.now()}-${Math.random()}`, text, tone });
    };

    const analyzerReady = runtimeStatus ? Boolean(runtimeStatus?.analyzer?.available) : true;
    const exiftoolReady = runtimeStatus ? Boolean(runtimeStatus?.exiftool?.available && runtimeStatus?.exiftool?.ready) : true;
    const hasRuntimeIssue = !analyzerReady || !exiftoolReady;

    useEffect(() => {
        if (activeTab !== 'shortcuts') setRecordingActionId(null);
    }, [activeTab]);

    // Global capture listener while recording a keybinding
    useEffect(() => {
        if (!recordingActionId || !editable) return;
        const onKeyDown = (event) => {
            event.preventDefault();
            event.stopPropagation();
            const recorded = recordBindingFromEvent(event, activePlatform);
            if (recorded.ignore) return;
            if (recorded.cancel) {
                setRecordingActionId(null);
                pushToast('已取消按键录入');
                return;
            }
            if (recorded.error) {
                pushToast(recorded.error, 'warning');
                return;
            }

            const result = applyKeyRebind(recordingActionId, recorded.binding, {
                scheme,
                platform: activePlatform,
                customKeybindings,
            });
            setRecordingActionId(null);

            if (!result.changed) {
                pushToast(`「${getActionLabel(recordingActionId)}」当前已绑定为 ${formatBindingText(recorded.binding, activePlatform)}`);
                return;
            }

            onChangeGeneralPreference({
                shortcutPlatform: activePlatform,
                customKeybindings: result.nextCustomKeybindings,
            });
            const labelText = formatBindingText(recorded.binding, activePlatform);
            pushToast(
                result.swappedWith
                    ? `已将「${getActionLabel(recordingActionId)}」改为 ${labelText}（与「${result.swappedWith.label}」互换）`
                    : `已将「${getActionLabel(recordingActionId)}」改为 ${labelText}`
            );
        };

        const onPointerDown = (event) => {
            if (!event.target?.closest?.('[data-keybind-trigger="true"]')) {
                setRecordingActionId(null);
            }
        };

        window.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('pointerdown', onPointerDown, true);
        return () => {
            window.removeEventListener('keydown', onKeyDown, true);
            window.removeEventListener('pointerdown', onPointerDown, true);
        };
    }, [recordingActionId, editable, activePlatform, scheme, customKeybindings, onChangeGeneralPreference]);

    const handleSelectPreset = (presetId) => {
        setRecordingActionId(null);
        onChangeGeneralPreference({ shortcutScheme: presetId, shortcutPlatform: activePlatform });
        const presetName = PRESET_LIST.find((p) => p.id === presetId)?.name || presetId;
        pushToast(`已切换为「${presetName}」`);
    };

    const handleKeycapClick = (actionId) => {
        if (!editable) {
            // Smooth desktop ergonomics: clicking any keycap switches to Custom and starts recording immediately
            onChangeGeneralPreference({ shortcutScheme: 'custom', shortcutPlatform: activePlatform });
            setRecordingActionId(actionId);
            pushToast(`已切至「自定义」，请按下「${getActionLabel(actionId)}」的新按键`);
            return;
        }
        setRecordingActionId((prev) => (prev === actionId ? null : actionId));
    };

    const handleResetAction = (actionId) => {
        setRecordingActionId(null);
        const nextCustom = resetActionBinding(actionId, { platform: activePlatform, customKeybindings });
        onChangeGeneralPreference({ customKeybindings: nextCustom });
        pushToast(`已恢复「${getActionLabel(actionId)}」为 ${formatBindingText(base[actionId], activePlatform)}`);
    };

    const handleResetCurrentPlatform = () => {
        setRecordingActionId(null);
        const nextCustom = resetPlatformBindings({ platform: activePlatform, customKeybindings });
        onChangeGeneralPreference({ customKeybindings: nextCustom });
        pushToast('已恢复默认键位');
    };

    const handlePickDefaultExportDir = async () => {
        const res = await Bridge.selectExportDirectory();
        if (res?.success && res.path) {
            onChangeStoragePreference({ defaultExportStrategy: 'default', defaultExportDir: res.path });
            pushToast('已更新默认导出位置');
        }
    };

    const handleClearDefaultExportDir = () => {
        onChangeStoragePreference({ defaultExportDir: '' });
        pushToast('已清除默认导出位置');
    };

    const handleCleanupCache = async () => {
        const result = await Bridge.cleanupCache();
        if (!result?.success) {
            pushToast('缓存清理失败', 'danger');
            return;
        }
        const thumbMsg = result.thumbDeletedFiles > 0
            ? `，释放缩略图缓存 ${formatBytes(result.thumbFreedBytes || 0)}`
            : '';
        pushToast(`已清理 ${result.cleaned || 0} 个临时缓存${thumbMsg}`, 'info');
    };

    const handleExportDiagnostics = async () => {
        try {
            const res = await Bridge.exportDiagnostics();
            if (res?.canceled) return;
            if (res?.success) {
                pushToast('已导出脱敏诊断报告（不含照片与文件名）', 'info');
            } else {
                pushToast(`导出诊断报告失败：${res?.error || '请稍后重试'}`, 'danger');
            }
        } catch (error) {
            pushToast(`导出诊断报告失败：${error.message}`, 'danger');
        }
    };

    const handleOpenPath = async (target, label) => {
        const result = await Bridge.openRuntimePath(target);
        pushToast(
            result?.success ? `已打开${label}` : `${label}打开失败`,
            result?.success ? 'info' : 'danger'
        );
    };

    const effectiveUpdate = updateState || {
        status: 'idle',
        currentVersion: '1.5.0',
        latestVersion: null,
        platform: activePlatform === 'win' ? 'win32' : 'darwin',
        arch: '',
    };
    const updateStatus = effectiveUpdate.status || 'idle';
    const isCheckingUpdate = updateStatus === 'checking';
    const isDownloadingUpdate = updateStatus === 'downloading';
    const isMacPlatform = effectiveUpdate.platform !== 'win32';
    const isSparkleEngine = effectiveUpdate.engine === 'sparkle';
    const hasUpdateBadge = updateStatus === 'available' || updateStatus === 'downloaded';

    const handleCheckUpdates = async () => {
        if (isCheckingUpdate || isDownloadingUpdate) return;
        const result = await Bridge.checkForUpdates({ manual: true });
        if (!result) return;
        if (result.engine === 'sparkle' && result.status === 'checking') {
            pushToast('正在检查可用更新');
        } else if (result.status === 'available') {
            pushToast(`发现新版本 v${result.latestVersion}`);
        } else if (result.status === 'downloaded') {
            pushToast(`v${result.latestVersion} 安装包已就绪`);
        } else if (result.status === 'up-to-date') {
            pushToast(`当前已是最新版本 v${result.currentVersion}`);
        } else if (result.status === 'error') {
            pushToast(result.error || '检查更新失败', 'warning');
        }
    };

    const handleDownloadUpdate = async () => {
        if (isDownloadingUpdate) return;
        const result = await Bridge.downloadUpdate();
        if (result?.status === 'downloaded') {
            pushToast(`v${result.latestVersion} 下载完成，可立即安装`);
        } else if (result?.status === 'error') {
            pushToast(result.error || '下载安装包失败', 'danger');
        }
    };

    const handleCancelDownload = async () => {
        await Bridge.cancelUpdateDownload();
        pushToast('已取消下载');
    };

    const handleOpenInstaller = async () => {
        const result = await Bridge.openUpdateInstaller();
        if (result?.success) {
            pushToast(isMacPlatform ? '已打开 DMG 镜像，拖入 Applications 覆盖即可' : '已启动新版安装程序');
        } else {
            pushToast(result?.error || '无法打开安装包', 'danger');
        }
    };

    const handleRevealInstaller = async () => {
        const result = await Bridge.revealUpdateInstaller();
        if (!result?.success) {
            pushToast(result?.error || '无法定位安装包', 'warning');
        }
    };

    const handleOpenReleasePage = async () => {
        await Bridge.openUpdateReleasePage();
    };

    const updateGeneral = (patch) => {
        onChangeGeneralPreference(patch);
        pushToast('设置已保存');
    };

    const updateStorage = (patch) => {
        onChangeStoragePreference(patch);
        pushToast('设置已保存');
    };

    const activeToast = localToast || pageToast;
    const dismissToast = () => {
        setLocalToast(null);
        onDismissToast?.();
    };

    const modSymbol = activePlatform === 'mac' ? '⌘' : 'Ctrl';
    const thumbCacheText = runtimeStatus?.thumbCache?.enabled
        ? ` · 缩略图缓存 ${formatBytes(runtimeStatus.thumbCache.bytes || 0) || '0 B'}`
        : '';

    return (
        <div className="relative h-full overflow-hidden">
            <div className="page-shell">
                {/* Centered 740px desktop settings column */}
                <div className="mx-auto w-full max-w-[740px]">
                    {/* Compact Header + Lightweight Segmented Navigation */}
                    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[color:var(--hairline)] pb-4">
                        <div className="flex items-center gap-4">
                            <h1 className="page-title">设置</h1>
                            <div
                                role="tablist"
                                aria-label="设置分组"
                                className="flex items-center rounded-[6px] border border-[color:var(--hairline)] bg-input p-0.5"
                            >
                                {[
                                    ['general', '常规'],
                                    ['shortcuts', '快捷键'],
                                    ['about', '关于与更新'],
                                ].map(([id, label]) => (
                                    <button
                                        key={id}
                                        type="button"
                                        role="tab"
                                        aria-selected={activeTab === id}
                                        onClick={() => setActiveTab(id)}
                                        className={`inline-flex h-7 items-center gap-1.5 rounded-[4px] px-3 text-xs font-medium transition-colors ${
                                            activeTab === id
                                                ? 'bg-card-soft text-app-text'
                                                : 'text-app-text-secondary hover:text-app-text'
                                        }`}
                                    >
                                        <span>{label}</span>
                                        {id === 'about' && hasUpdateBadge && (
                                            <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-label="有可用更新" />
                                        )}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <button
                            type="button"
                            className="btn-secondary h-7 px-2.5 text-[11.5px]"
                            onClick={() => {
                                setRecordingActionId(null);
                                onRestoreDefaults();
                                pushToast('已恢复全部默认设置');
                            }}
                        >
                            <RotateCcw className="h-3 w-3" />
                            恢复默认
                        </button>
                    </div>

                    {hasRuntimeIssue && (
                        <div
                            role="alert"
                            className="mt-4 flex items-start gap-2.5 rounded-[6px] border border-warning/35 bg-warning/[0.07] px-3.5 py-2.5 text-xs text-app-text"
                        >
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                            <div className="space-y-0.5">
                                {!analyzerReady && (
                                    <div>本地质检组件未就绪：{runtimeStatus?.analyzer?.reason || '请重新安装应用或检查运行环境'}</div>
                                )}
                                {!exiftoolReady && (
                                    <div>RAW 预览组件降级运行：{runtimeStatus?.exiftool?.error || 'JPG/PNG 可正常选片，RAW 预览可能受限'}</div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* TAB 1: GENERAL (Workflow & Appearance + Export & Path + Data & Advanced) */}
                    {activeTab === 'general' && (
                        <div className="mt-6 space-y-6">
                            <SettingsGroup title="选片与外观">
                                <SettingToggleRow
                                    title="导入后立即进入选片"
                                    description="导入或拖入照片目录后直接打开选片工作台"
                                    checked={Boolean(general.autoOpenOnImport)}
                                    onChange={(checked) => updateGeneral({ autoOpenOnImport: checked })}
                                />

                                <SettingRow
                                    title="默认质检尺度"
                                    description="控制初筛自动保留的严格程度，可在选片台随时调整"
                                >
                                    <select
                                        aria-label="默认质检尺度"
                                        className="input-field h-7 w-[172px] border-[color:var(--hairline)]"
                                        value={general.defaultScorePreset || 'balanced'}
                                        onChange={(event) => updateGeneral({ defaultScorePreset: event.target.value })}
                                    >
                                        <option value="strict">严格保留</option>
                                        <option value="balanced">平衡模式</option>
                                        <option value="loose">宽松保留</option>
                                    </select>
                                </SettingRow>

                                <SettingRow
                                    title="外观主题"
                                    description="深色暗房适合中性白平衡审片，浅色画廊适合明亮环境"
                                >
                                    <select
                                        aria-label="外观主题"
                                        className="input-field h-7 w-[172px] border-[color:var(--hairline)]"
                                        value={general.themeSyncMode || 'manual'}
                                        onChange={(event) => updateGeneral({ themeSyncMode: event.target.value })}
                                    >
                                        <option value="manual">深色暗房</option>
                                        <option value="light">浅色画廊</option>
                                        <option value="system">跟随系统</option>
                                    </select>
                                </SettingRow>

                                <SettingToggleRow
                                    title="侧边栏透亮玻璃"
                                    description="在 macOS 上启用毛玻璃半透明侧边栏，关闭时为纯色石墨灰"
                                    checked={Boolean(general.clearGlass)}
                                    onChange={(checked) => updateGeneral({ clearGlass: checked })}
                                />
                            </SettingsGroup>

                            <SettingsGroup title="导出与路径">
                                <SettingRow
                                    title="导出模式"
                                    description="选择每次手动指定输出目录，或自动输出到固定路径"
                                >
                                    <select
                                        aria-label="导出模式"
                                        className="input-field h-7 w-[172px] border-[color:var(--hairline)]"
                                        value={exportStrategy}
                                        onChange={(event) => updateStorage({ defaultExportStrategy: event.target.value })}
                                    >
                                        <option value="manual">每次手动选择位置</option>
                                        <option value="default">默认位置导出</option>
                                    </select>
                                </SettingRow>

                                {exportStrategy === 'default' && (
                                    <SettingRow
                                        title="默认导出位置"
                                        description={defaultExportDir || '未配置，首次导出时弹窗选择并自动记住'}
                                    >
                                        <button
                                            type="button"
                                            className="btn-secondary h-7 px-2.5 text-[11px]"
                                            onClick={handlePickDefaultExportDir}
                                        >
                                            <FolderOpen className="h-3 w-3" />
                                            {defaultExportDir ? '更改位置' : '选择文件夹'}
                                        </button>
                                        {defaultExportDir && (
                                            <button
                                                type="button"
                                                aria-label="清除默认导出位置"
                                                title="清除默认位置"
                                                className="icon-button h-7 w-7 border-[color:var(--hairline)]"
                                                onClick={handleClearDefaultExportDir}
                                            >
                                                <X className="h-3 w-3" />
                                            </button>
                                        )}
                                    </SettingRow>
                                )}
                            </SettingsGroup>

                            <SettingsGroup title="数据与高级">
                                <SettingRow
                                    title="本地缓存与数据目录"
                                    description={`已保存 ${storageInfo?.projectCount ?? 0} 个本地项目${thumbCacheText}`}
                                >
                                    <button
                                        type="button"
                                        className="btn-secondary h-7 px-2.5 text-[11px]"
                                        onClick={() => handleOpenPath('userData', '应用数据目录')}
                                    >
                                        <FolderOpen className="h-3 w-3" />
                                        数据目录
                                    </button>
                                    <button
                                        type="button"
                                        className="btn-secondary h-7 px-2.5 text-[11px]"
                                        onClick={handleCleanupCache}
                                    >
                                        <Trash2 className="h-3 w-3" />
                                        清理缓存
                                    </button>
                                </SettingRow>

                                <SettingToggleRow
                                    title="显示算法诊断参数"
                                    description="在选片台检查器中显示锐度值 (FM)、维度权重、人脸方差与复核上限"
                                    checked={Boolean(general.showDebugMetrics)}
                                    onChange={(checked) => updateGeneral({ showDebugMetrics: checked })}
                                />

                                <SettingRow
                                    title="诊断报告"
                                    description="导出不含照片、文件名和个人路径的脱敏日志，方便反馈排障"
                                >
                                    <button
                                        type="button"
                                        className="btn-secondary h-7 px-2.5 text-[11px]"
                                        onClick={handleExportDiagnostics}
                                    >
                                        <Download className="h-3 w-3" />
                                        导出诊断报告
                                    </button>
                                </SettingRow>
                            </SettingsGroup>
                        </div>
                    )}

                    {/* TAB 2: SHORTCUTS (Flat hairline rows, tactile physical keycaps, zero nested-box bloat) */}
                    {activeTab === 'shortcuts' && (
                        <div className="mt-6 space-y-6">
                            {/* Preset selector */}
                            <section>
                                <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
                                    <h2 className="text-[11px] font-medium tracking-[0.04em] text-app-text-tertiary">
                                        快捷键方案
                                    </h2>
                                    <div className="flex items-center gap-2">
                                        {editable && isCustomized && (
                                            <button
                                                type="button"
                                                onClick={handleResetCurrentPlatform}
                                                className="inline-flex items-center gap-1 text-[11px] text-app-text-secondary transition-colors hover:text-app-text"
                                            >
                                                <RotateCcw className="h-3 w-3" />
                                                重置自定义键位
                                            </button>
                                        )}
                                        <span className="text-[11px] text-app-text-tertiary">
                                            点击任意键帽可直接改键 · Esc 取消
                                        </span>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                    {PRESET_LIST.map((preset) => {
                                        const selected = scheme === preset.id;
                                        return (
                                            <button
                                                key={preset.id}
                                                type="button"
                                                aria-pressed={selected}
                                                onClick={() => handleSelectPreset(preset.id)}
                                                className={`flex flex-col items-start rounded-[7px] border px-3 py-2.5 text-left transition-colors duration-[80ms] ${
                                                    selected
                                                        ? 'border-accent/60 bg-accent/[0.08]'
                                                        : 'border-[color:var(--hairline)] bg-card hover:border-[color:var(--hairline-hover)]'
                                                }`}
                                            >
                                                <div className="flex w-full items-center justify-between gap-1.5">
                                                    <span className={`text-xs font-medium ${selected ? 'text-accent' : 'text-app-text'}`}>
                                                        {preset.name}
                                                    </span>
                                                    {selected && (
                                                        <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                                                    )}
                                                </div>
                                                <span className="mt-1 font-mono text-[10.5px] text-app-text-tertiary">
                                                    {preset.editable && selected && isCustomized
                                                        ? `已自定义 ${customCount} 项`
                                                        : preset.summary}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </section>

                            {/* Flat hairline keycap rows grouped cleanly */}
                            {SHORTCUT_GROUPS.map((group) => (
                                <SettingsGroup key={group.id} title={group.title}>
                                    {group.actions.map((action) => {
                                        const isRecording = recordingActionId === action.id;
                                        const currentBinding = bindings[action.id];
                                        const isModified = editable && currentBinding !== base[action.id];
                                        return (
                                            <div
                                                key={action.id}
                                                className={`flex items-center justify-between gap-4 px-4 py-2.5 transition-colors ${
                                                    isRecording ? 'bg-accent/[0.07]' : ''
                                                }`}
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-app-text">
                                                        <span>{action.label}</span>
                                                        {isModified && !isRecording && (
                                                            <span className="h-1.5 w-1.5 rounded-full bg-accent" title="已自定义" />
                                                        )}
                                                    </div>
                                                    <div className="truncate text-[11px] text-app-text-tertiary">
                                                        {action.desc}
                                                    </div>
                                                </div>

                                                <div className="flex shrink-0 items-center gap-1.5">
                                                    {isModified && !isRecording && (
                                                        <button
                                                            type="button"
                                                            aria-label={`重置${action.label}快捷键`}
                                                            title={`恢复默认 (${formatBindingText(base[action.id], activePlatform)})`}
                                                            onClick={() => handleResetAction(action.id)}
                                                            className="flex h-6 w-6 items-center justify-center rounded-[4px] text-app-text-tertiary transition-colors hover:bg-card-soft hover:text-app-text"
                                                        >
                                                            <RotateCcw className="h-3 w-3" />
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        data-keybind-trigger="true"
                                                        aria-label={`修改${action.label}快捷键`}
                                                        onClick={() => handleKeycapClick(action.id)}
                                                        className="group/keycap inline-flex items-center rounded-[6px] p-0.5 transition-opacity hover:opacity-90"
                                                        title={editable ? '点击修改按键' : '点击后将切至「自定义」并录入新按键'}
                                                    >
                                                        {isRecording ? (
                                                            <span className="inline-flex h-[26px] items-center rounded-[5px] border border-accent bg-accent/15 px-2.5 font-mono text-[10.5px] font-medium text-accent">
                                                                请按键…
                                                            </span>
                                                        ) : (
                                                            <PhysicalKeycaps
                                                                binding={currentBinding}
                                                                platform={activePlatform}
                                                                active={isModified}
                                                            />
                                                        )}
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </SettingsGroup>
                            ))}

                            {/* Quiet fixed system shortcuts legend */}
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-[11px] text-app-text-tertiary">
                                <span>系统固定：</span>
                                <span><kbd className="kbd-cap mr-1 text-app-text-secondary">1-5</kbd>打星</span>
                                <span><kbd className="kbd-cap mr-1 text-app-text-secondary">0</kbd>清星</span>
                                <span><kbd className="kbd-cap mr-1 text-app-text-secondary">← →</kbd>切图</span>
                                <span><kbd className="kbd-cap mr-1 text-app-text-secondary">↑ ↓</kbd>对比候选</span>
                                <span><kbd className="kbd-cap mr-1 text-app-text-secondary">{modSymbol}\</kbd>侧边栏</span>
                                <span><kbd className="kbd-cap mr-1 text-app-text-secondary">Esc</kbd>返回</span>
                            </div>
                        </div>
                    )}

                    {/* TAB 3: ABOUT & UPDATES (Clean product copy, zero developer/engine stack logs) */}
                    {activeTab === 'about' && (
                        <div className="mt-6 space-y-6">
                            <SettingsGroup title="版本与更新">
                                <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-4">
                                    <div className="flex items-center gap-3">
                                        <img
                                            src={appIcon}
                                            alt="LumiCull 择光"
                                            draggable={false}
                                            className="h-10 w-10 shrink-0 rounded-[9px] object-cover ring-1 ring-black/10 dark:ring-white/10"
                                        />
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[14px] font-semibold tracking-[-0.015em] text-app-text">
                                                    LumiCull
                                                </span>
                                                <span className="h-3 w-px bg-black/15 dark:bg-white/15" aria-hidden="true" />
                                                <span className="text-[12.5px] text-app-text-secondary">择光</span>
                                                <span className="font-mono text-[11px] text-app-text-tertiary">
                                                    v{effectiveUpdate.currentVersion || '1.5.0'}
                                                </span>
                                                {updateStatus === 'up-to-date' && (
                                                    <span className="inline-flex items-center gap-1 text-[11px] text-success">
                                                        <CheckCircle2 className="h-3 w-3" />
                                                        已是最新
                                                    </span>
                                                )}
                                                {updateStatus === 'available' && effectiveUpdate.latestVersion && (
                                                    <span className="status-pill status-pill-info font-mono text-[10px]">
                                                        v{effectiveUpdate.latestVersion} 可用
                                                    </span>
                                                )}
                                                {updateStatus === 'downloaded' && effectiveUpdate.latestVersion && (
                                                    <span className="status-pill status-pill-success font-mono text-[10px]">
                                                        v{effectiveUpdate.latestVersion} 已就绪
                                                    </span>
                                                )}
                                            </div>
                                            <div className="mt-0.5 text-[11px] text-app-text-tertiary">
                                                {effectiveUpdate.checkedAt
                                                    ? `上次检查 ${formatCheckTime(effectiveUpdate.checkedAt)}`
                                                    : '本地离线初筛与人像眼部检视'}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            disabled={isCheckingUpdate || isDownloadingUpdate}
                                            onClick={handleCheckUpdates}
                                            className="btn-secondary h-7 px-2.5 text-[11px]"
                                        >
                                            <RefreshCw className={`h-3 w-3 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
                                            {isCheckingUpdate ? '正在检查…' : '立即检查更新'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleOpenReleasePage}
                                            className="btn-secondary h-7 px-2.5 text-[11px]"
                                        >
                                            <ExternalLink className="h-3 w-3" />
                                            发行说明
                                        </button>
                                    </div>
                                </div>

                                <SettingToggleRow
                                    title="启动时自动检查更新"
                                    description="仅读取版本清单，不上传照片或任何本地数据"
                                    checked={general.autoCheckUpdates !== false}
                                    onChange={(checked) => updateGeneral({ autoCheckUpdates: checked })}
                                />

                                {updateStatus === 'available' && (
                                    <div className="space-y-3 bg-accent/[0.04] px-4 py-3.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div>
                                                <div className="text-xs font-medium text-app-text">
                                                    {effectiveUpdate.releaseName || `LumiCull 择光 v${effectiveUpdate.latestVersion}`}
                                                </div>
                                                <div className="mt-0.5 font-mono text-[10.5px] text-app-text-tertiary">
                                                    {effectiveUpdate.publishedAt ? `发布于 ${formatReleaseDate(effectiveUpdate.publishedAt)}` : ''}
                                                    {effectiveUpdate.asset?.size ? ` · ${formatBytes(effectiveUpdate.asset.size)}` : ''}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                {(isSparkleEngine || effectiveUpdate.asset?.downloadUrl) && (
                                                    <button
                                                        type="button"
                                                        onClick={handleDownloadUpdate}
                                                        className="btn-primary h-7 px-3 text-[11px]"
                                                    >
                                                        <Download className="h-3 w-3" />
                                                        {isSparkleEngine ? '下载并更新' : isMacPlatform ? '下载安装包' : '下载更新'}
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={handleOpenReleasePage}
                                                    className="btn-secondary h-7 px-2.5 text-[11px]"
                                                >
                                                    前往下载页
                                                </button>
                                            </div>
                                        </div>
                                        {effectiveUpdate.releaseNotes && (
                                            <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-[5px] border border-[color:var(--hairline)] bg-input px-3 py-2 font-sans text-[11px] leading-relaxed text-app-text-secondary">
                                                {effectiveUpdate.releaseNotes}
                                            </pre>
                                        )}
                                    </div>
                                )}

                                {updateStatus === 'downloading' && (
                                    <div className="space-y-2 px-4 py-3.5">
                                        <div className="flex items-center justify-between gap-2 text-xs">
                                            <span className="font-medium text-app-text">
                                                正在下载 v{effectiveUpdate.latestVersion}
                                            </span>
                                            <div className="flex items-center gap-2.5 font-mono text-[11px] text-app-text-secondary">
                                                <span>
                                                    {formatBytes(effectiveUpdate.progress?.transferred || 0)}
                                                    {effectiveUpdate.progress?.total ? ` / ${formatBytes(effectiveUpdate.progress.total)}` : ''}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={handleCancelDownload}
                                                    className="btn-secondary h-6 px-2 text-[10.5px]"
                                                >
                                                    取消
                                                </button>
                                            </div>
                                        </div>
                                        <div className="h-1 w-full overflow-hidden rounded-full bg-card-soft">
                                            <div
                                                className="h-full w-full origin-left bg-accent transition-transform duration-150"
                                                style={{ transform: `scaleX(${Math.max(0.02, (effectiveUpdate.progress?.percent || 0) / 100)})` }}
                                            />
                                        </div>
                                    </div>
                                )}

                                {updateStatus === 'downloaded' && (
                                    <div className="flex flex-wrap items-center justify-between gap-3 bg-success/[0.05] px-4 py-3.5">
                                        <div className="min-w-0">
                                            <div className="text-xs font-medium text-app-text">
                                                v{effectiveUpdate.latestVersion} 安装包已就绪
                                            </div>
                                            {isMacPlatform && (
                                                <div className="mt-0.5 text-[11px] text-app-text-secondary">
                                                    打开镜像后拖入 Applications 覆盖即可完成更新
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={handleOpenInstaller}
                                                className="btn-primary h-7 px-3 text-[11px]"
                                            >
                                                <FolderOpen className="h-3 w-3" />
                                                {isMacPlatform ? '打开安装镜像' : '运行安装程序'}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleRevealInstaller}
                                                className="btn-secondary h-7 px-2.5 text-[11px]"
                                            >
                                                {isMacPlatform ? '在 Finder 中显示' : '打开所在目录'}
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {updateStatus === 'error' && (
                                    <div className="flex items-center justify-between gap-2 bg-warning/[0.06] px-4 py-3 text-xs">
                                        <span className="text-app-text">{effectiveUpdate.error || '检查更新失败，请稍后重试'}</span>
                                        <div className="flex items-center gap-2">
                                            <button type="button" onClick={handleCheckUpdates} className="btn-secondary h-6 px-2 text-[11px]">
                                                重试
                                            </button>
                                            <button type="button" onClick={handleOpenReleasePage} className="btn-secondary h-6 px-2 text-[11px]">
                                                手动下载
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </SettingsGroup>
                        </div>
                    )}
                </div>
            </div>
            <PageToast toast={activeToast} onDismiss={dismissToast} />
        </div>
    );
}

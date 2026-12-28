import React from 'react';

/**
 * Right-side top bar content for non-culling pages (Library & Preferences).
 * The left macOS traffic-light neighbor controls ([◧], App Icon, Brand) live in
 * the unified Scheme A top cap in App.jsx so their coordinates never shift.
 */
export default function Header({ runtimeStatus }) {
    const analyzerReady = runtimeStatus?.analyzer?.available === true;
    const exiftoolReady = runtimeStatus?.exiftool?.ready && runtimeStatus?.exiftool?.available;
    const hasIssue = Boolean(runtimeStatus && (!analyzerReady || !exiftoolReady));
    const issueLabel = !analyzerReady ? '本地引擎不可用' : 'RAW 预览受限';
    const issueTone = !analyzerReady ? 'text-danger' : 'text-warning';
    const issueDot = !analyzerReady ? 'bg-danger' : 'bg-warning';

    return (
        <header className="app-drag flex h-[44px] w-full items-center justify-end pr-4">
            {hasIssue ? (
                <div className="app-no-drag flex shrink-0 items-center gap-2">
                    <div
                        className="flex items-center gap-1.5 rounded-[6px] border border-[color:var(--hairline)] bg-input px-2.5 py-0.5"
                        title={runtimeStatus?.analyzer?.reason || runtimeStatus?.exiftool?.error || '本地离线视觉引擎状态'}
                    >
                        <span className={`h-1.5 w-1.5 rounded-full ${issueDot}`} />
                        <span className={`font-mono text-[10px] tracking-[0.04em] ${issueTone}`}>
                            {issueLabel}
                        </span>
                    </div>
                </div>
            ) : null}
        </header>
    );
}

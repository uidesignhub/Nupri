import { useEffect, useRef, useState } from 'react';
import {
  MessageSquareText,
  Mic,
  Send,
  Settings,
  SplitSquareVertical,
  X,
} from 'lucide-react';
import { AppLockScreen } from './components/translator/AppLockScreen';
import { CenterSeam } from './components/translator/CenterSeam';
import { LanguagePickerModal } from './components/translator/LanguagePickerModal';
import { OfflineIndicator } from './components/translator/OfflineIndicator';
import { SessionPanel } from './components/translator/SessionPanel';
import { SpeakerPane } from './components/translator/SpeakerPane';
import { TextTranslateView } from './components/translator/TextTranslateView';
import { VoiceHeroView } from './components/translator/VoiceHeroView';
import { WaveformBars } from './components/translator/WaveformBars';
import { useConversation } from './store/useConversation';
import {
  clearPinConfig,
  hashPin,
  loadPinConfig,
  savePinConfig,
  type PinLockConfig,
} from './utils/security';

type MainView = 'voice' | 'text' | 'split';

export default function App() {
  const { state, actions } = useConversation();
  const [darkMode, setDarkMode] = useState(true);
  const [activeView, setActiveView] = useState<MainView>('voice');
  const [pickerTarget, setPickerTarget] = useState<'A' | 'B' | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState<'voice' | 'session' | 'wiring'>('session');

  const [pinConfig, setPinConfig] = useState<PinLockConfig | null>(() => loadPinConfig());
  const [isLocked, setIsLocked] = useState<boolean>(() => Boolean(loadPinConfig()));

  const holdStartedAtRef = useRef<number | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', darkMode);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', darkMode ? '#0e1110' : '#f4f6f5');
    }
  }, [darkMode]);

  // Auto-lock when returning to the app if user enabled it
  useEffect(() => {
    if (!pinConfig?.autoLockOnHide) return;
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (pinConfig.clearOnLock) {
          actions.clearChat();
        }
        setIsLocked(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [pinConfig, actions]);

  // Global release guard for hold-and-release on the center floating Voice mic button
  useEffect(() => {
    const onGlobalRelease = () => {
      if (holdStartedAtRef.current === null) return;
      const heldMs = Date.now() - holdStartedAtRef.current;
      holdStartedAtRef.current = null;
      if (heldMs >= 220) {
        actions.stopSpeaking();
      }
    };
    window.addEventListener('pointerup', onGlobalRelease, true);
    window.addEventListener('pointercancel', onGlobalRelease, true);
    window.addEventListener('touchend', onGlobalRelease, true);
    window.addEventListener('touchcancel', onGlobalRelease, true);
    return () => {
      window.removeEventListener('pointerup', onGlobalRelease, true);
      window.removeEventListener('pointercancel', onGlobalRelease, true);
      window.removeEventListener('touchend', onGlobalRelease, true);
      window.removeEventListener('touchcancel', onGlobalRelease, true);
    };
  }, [actions]);

  const openMobileTab = (tab: 'voice' | 'session' | 'wiring') => {
    setSheetTab(tab);
    setSheetOpen(true);
  };

  const handleSetPin = async (pin: string, autoLockOnHide: boolean, clearOnLock: boolean) => {
    const { saltHex, hashHex } = await hashPin(pin);
    const next: PinLockConfig = { saltHex, hashHex, autoLockOnHide, clearOnLock };
    savePinConfig(next);
    setPinConfig(next);
  };

  const handleUpdatePinOptions = (patch: { autoLockOnHide?: boolean; clearOnLock?: boolean }) => {
    if (!pinConfig) return;
    const next: PinLockConfig = { ...pinConfig, ...patch };
    savePinConfig(next);
    setPinConfig(next);
  };

  const handleRemovePin = () => {
    clearPinConfig();
    setPinConfig(null);
    setIsLocked(false);
  };

  const handleLockNow = () => {
    actions.stopPlayback();
    actions.cancelSpeaking();
    if (pinConfig?.clearOnLock) {
      actions.clearChat();
    }
    setSheetOpen(false);
    setIsLocked(true);
  };

  const isListeningA = state.phase === 'listening' && state.activeSpeaker === 'A';
  const isTranslatingA = state.phase === 'translating' && state.activeSpeaker === 'A';

  const handleDockMicPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activeView !== 'voice') {
      setActiveView('voice');
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on older browsers
    }
    if (isListeningA) {
      holdStartedAtRef.current = null;
      actions.stopSpeaking();
      return;
    }
    holdStartedAtRef.current = Date.now();
    void actions.startSpeaking('A');
  };

  const handleDockMicRelease = (e: React.PointerEvent<HTMLButtonElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    if (holdStartedAtRef.current === null) return;
    const heldMs = Date.now() - holdStartedAtRef.current;
    holdStartedAtRef.current = null;
    if (heldMs >= 220) {
      actions.stopSpeaking();
    }
  };

  return (
    <div className="h-[100dvh] w-full overflow-hidden bg-[#F4F6F5] dark:bg-[#0E1110] text-[#0E1110] dark:text-[#F2F7F5] flex flex-col lg:grid lg:grid-cols-[1fr_400px]">
      <OfflineIndicator />

      {/* App Privacy PIN Lock Overlay */}
      {isLocked && pinConfig && (
        <AppLockScreen config={pinConfig} onUnlock={() => setIsLocked(false)} />
      )}

      {/* Primary Workspace Column */}
      <main className="flex-1 min-h-0 flex flex-col lg:border-r lg:border-black/[0.08] lg:dark:border-white/[0.07] pt-safe">
        {activeView === 'voice' && (
          <VoiceHeroView
            sourceLanguage={state.settings.languageA}
            targetLanguage={state.settings.languageB}
            messages={state.messages}
            phase={state.phase}
            activePlaybackMessageId={state.activePlaybackMessageId}
            partialTranscript={state.activeSpeaker === 'A' ? state.partialTranscript : ''}
            recordingSeconds={state.activeSpeaker === 'A' ? state.recordingSeconds : 0}
            useRealMic={state.settings.useRealMicInDemo}
            micPermission={state.micPermission}
            lastError={state.lastError}
            globalMuted={state.settings.globalMuted}
            voiceOutputMode={state.settings.voiceOutputMode}
            hasPinLock={Boolean(pinConfig)}
            onOpenPicker={(which) => setPickerTarget(which)}
            onSwapLanguages={actions.swapLanguages}
            onQuickSwitchTarget={(code) => actions.setLanguage('B', code)}
            onReplay={(msg) => void actions.replayMessage(msg)}
            onStopPlayback={actions.stopPlayback}
            onToggleMessageMute={actions.toggleMessageMute}
            onDismissError={actions.dismissError}
            onRequestMic={() => void actions.requestMicPermission()}
            onLockNow={handleLockNow}
          />
        )}

        {activeView === 'text' && (
          <TextTranslateView
            sourceLanguage={state.settings.languageA}
            targetLanguage={state.settings.languageB}
            messages={state.messages}
            activePlaybackMessageId={state.activePlaybackMessageId}
            globalMuted={state.settings.globalMuted}
            isTranslating={state.phase === 'translating'}
            onOpenPicker={(which) => setPickerTarget(which)}
            onSwapLanguages={actions.swapLanguages}
            onSubmitText={(text) => void actions.submitTyped('A', text)}
            onReplay={(msg) => void actions.replayMessage(msg)}
            onStopPlayback={actions.stopPlayback}
          />
        )}

        {activeView === 'split' && (
          <div className="flex-1 min-h-0 flex flex-col">
            <SpeakerPane
              speaker="B"
              rotated={state.settings.rotateTopPanel}
              selectedLanguage={state.settings.languageB}
              otherLanguage={state.settings.languageA}
              messages={state.messages}
              phase={state.phase}
              activeSpeaker={state.activeSpeaker}
              activePlaybackMessageId={state.activePlaybackMessageId}
              partialTranscript={state.activeSpeaker === 'B' ? state.partialTranscript : ''}
              recordingSeconds={state.activeSpeaker === 'B' ? state.recordingSeconds : 0}
              useRealMic={state.settings.useRealMicInDemo}
              micPermission={state.micPermission}
              lastError={state.lastError}
              globalMuted={state.settings.globalMuted}
              voiceProfile={state.voiceProfiles.B}
              voiceOutputMode={state.settings.voiceOutputMode}
              onSelectLanguage={(code) => actions.setLanguage('B', code)}
              onStartSpeaking={() => void actions.startSpeaking('B')}
              onStopSpeaking={actions.stopSpeaking}
              onCancelSpeaking={actions.cancelSpeaking}
              onSubmitTyped={(text) => void actions.submitTyped('B', text)}
              onReplay={(msg) => void actions.replayMessage(msg)}
              onStopPlayback={actions.stopPlayback}
              onToggleMessageMute={actions.toggleMessageMute}
              onDismissError={actions.dismissError}
              onRequestMic={() => void actions.requestMicPermission()}
              onOpenVoiceSetup={() => openMobileTab('voice')}
            />

            <CenterSeam
              rotateTopPanel={state.settings.rotateTopPanel}
              autoDetect={state.settings.autoDetect}
              globalMuted={state.settings.globalMuted}
              hasMessages={state.messages.length > 0}
              onSwap={actions.swapLanguages}
              onToggleRotate={actions.toggleRotateTop}
              onToggleAutoDetect={actions.toggleAutoDetect}
              onToggleGlobalMute={actions.toggleGlobalMute}
              onClearChat={actions.clearChat}
              onOpenSheet={() => openMobileTab('session')}
            />

            <SpeakerPane
              speaker="A"
              rotated={false}
              selectedLanguage={state.settings.languageA}
              otherLanguage={state.settings.languageB}
              messages={state.messages}
              phase={state.phase}
              activeSpeaker={state.activeSpeaker}
              activePlaybackMessageId={state.activePlaybackMessageId}
              partialTranscript={state.activeSpeaker === 'A' ? state.partialTranscript : ''}
              recordingSeconds={state.activeSpeaker === 'A' ? state.recordingSeconds : 0}
              useRealMic={state.settings.useRealMicInDemo}
              micPermission={state.micPermission}
              lastError={state.lastError}
              globalMuted={state.settings.globalMuted}
              voiceProfile={state.voiceProfiles.A}
              voiceOutputMode={state.settings.voiceOutputMode}
              onSelectLanguage={(code) => actions.setLanguage('A', code)}
              onStartSpeaking={() => void actions.startSpeaking('A')}
              onStopSpeaking={actions.stopSpeaking}
              onCancelSpeaking={actions.cancelSpeaking}
              onSubmitTyped={(text) => void actions.submitTyped('A', text)}
              onReplay={(msg) => void actions.replayMessage(msg)}
              onStopPlayback={actions.stopPlayback}
              onToggleMessageMute={actions.toggleMessageMute}
              onDismissError={actions.dismissError}
              onRequestMic={() => void actions.requestMicPermission()}
              onOpenVoiceSetup={() => openMobileTab('voice')}
            />
          </div>
        )}

        {/* Signature Curved Dark Bottom Navigation Dock (matching template) */}
        <nav
          aria-label="Primary translation modes"
          className="shrink-0 relative z-20 bg-white dark:bg-[#0A0D0C] border-t border-black/[0.08] dark:border-white/[0.07] rounded-t-3xl px-4 pt-2 pb-2 pb-safe"
        >
          <div className="max-w-md mx-auto flex items-center justify-around gap-2 min-h-[54px]">
            {/* Text Translation Tab */}
            <button
              type="button"
              onClick={() => setActiveView('text')}
              aria-current={activeView === 'text' ? 'page' : undefined}
              className={`min-w-[48px] min-h-[48px] rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                activeView === 'text'
                  ? 'bg-[#10E89A] text-[#07140F]'
                  : 'text-[#6B7873] dark:text-[#8A9691] hover:text-[#0E1110] dark:hover:text-white'
              }`}
              title="Text Translation & Suggestions"
              aria-label="Text translation"
            >
              <MessageSquareText className="w-5 h-5" />
            </button>

            {/* Face-to-Face 180° Split Screen Tab */}
            <button
              type="button"
              onClick={() => setActiveView('split')}
              aria-current={activeView === 'split' ? 'page' : undefined}
              className={`min-w-[48px] min-h-[48px] rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                activeView === 'split'
                  ? 'bg-[#10E89A] text-[#07140F]'
                  : 'text-[#6B7873] dark:text-[#8A9691] hover:text-[#0E1110] dark:hover:text-white'
              }`}
              title="Face-to-Face 180° Split Screen"
              aria-label="Face-to-face split screen"
            >
              <SplitSquareVertical className="w-5 h-5" />
            </button>

            {/* Cancel Recording Button when Voice Hero is actively recording */}
            {activeView === 'voice' && isListeningA && (
              <button
                type="button"
                onClick={actions.cancelSpeaking}
                className="min-w-[44px] min-h-[44px] rounded-full inline-flex items-center justify-center bg-red-500/15 text-red-500 hover:bg-red-500/25 cursor-pointer"
                aria-label="Cancel recording"
                title="Cancel recording"
              >
                <X className="w-5 h-5" />
              </button>
            )}

            {/* Raised Center Mint-Emerald Voice Mic CTA */}
            <div className="relative flex items-center justify-center">
              {activeView === 'voice' && isListeningA && (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-[#10E89A]/40 animate-mic-ring pointer-events-none"
                />
              )}
              <button
                type="button"
                disabled={activeView === 'voice' && isTranslatingA}
                onPointerDown={handleDockMicPointerDown}
                onPointerUp={handleDockMicRelease}
                onPointerCancel={handleDockMicRelease}
                onContextMenu={(e) => e.preventDefault()}
                className={`relative min-w-[58px] h-[58px] px-3 rounded-full inline-flex items-center justify-center gap-1.5 font-bold active:scale-95 transition-transform select-none touch-none cursor-pointer disabled:opacity-60 ${
                  activeView === 'voice'
                    ? 'bg-[#10E89A] text-[#07140F] shadow-lg shadow-[#10E89A]/25'
                    : 'bg-black/[0.06] text-[#4C5954] dark:bg-white/[0.08] dark:text-[#A3B0AB] hover:text-[#10E89A]'
                }`}
                aria-label={
                  activeView === 'voice' && isListeningA
                    ? 'Send voice for translation'
                    : 'Voice translation microphone'
                }
                title={
                  activeView === 'voice'
                    ? isListeningA
                      ? 'Tap to send now'
                      : 'Tap or hold to speak'
                    : 'Switch to Voice Translation'
                }
              >
                {activeView === 'voice' && isListeningA ? (
                  <>
                    <WaveformBars active tone="dark" size="sm" />
                    <Send className="w-4 h-4" />
                  </>
                ) : activeView === 'voice' && isTranslatingA ? (
                  <WaveformBars active tone="dark" size="sm" />
                ) : (
                  <Mic className="w-6 h-6" />
                )}
              </button>
            </div>

            {/* Settings, Install & Security Drawer Trigger */}
            <button
              type="button"
              onClick={() => openMobileTab('session')}
              className="lg:hidden min-w-[48px] min-h-[48px] rounded-full inline-flex items-center justify-center text-[#6B7873] dark:text-[#8A9691] hover:text-[#0E1110] dark:hover:text-white cursor-pointer"
              title="Install, Security & Voice Settings"
              aria-label="Open settings and security"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </nav>
      </main>

      {/* Desktop Companion Panel */}
      <div className="hidden lg:block h-full min-h-0">
        <SessionPanel
          state={state}
          darkMode={darkMode}
          pinConfig={pinConfig}
          initialTab="session"
          onToggleTheme={() => setDarkMode((prev) => !prev)}
          onToggleSaveHistory={actions.toggleSaveLocalHistory}
          onToggleGlobalMute={actions.toggleGlobalMute}
          onSetProviderMode={actions.setProviderMode}
          onSetVoiceOutputMode={actions.setVoiceOutputMode}
          onSetUseRealMic={(enabled) => void actions.setUseRealMic(enabled)}
          onRequestMic={() => void actions.requestMicPermission()}
          onSetVoiceConsent={actions.setVoiceConsent}
          onSaveVoiceSample={(speaker, blob, sec) =>
            void actions.saveVoiceSample(speaker, blob, sec)
          }
          onSyncVoiceProfile={(speaker) => void actions.syncVoiceProfileToProxy(speaker)}
          onDeleteVoiceProfile={(speaker) => void actions.deleteVoiceProfile(speaker)}
          onSetNextFault={actions.setNextFault}
          onSetProxyUrl={actions.setProxyBaseUrl}
          onClearChat={actions.clearChat}
          onSetPin={handleSetPin}
          onUpdatePinOptions={handleUpdatePinOptions}
          onRemovePin={handleRemovePin}
          onLockNow={handleLockNow}
        />
      </div>

      {/* Choose Language Full-Screen Picker (matches template left phone) */}
      {pickerTarget && (
        <LanguagePickerModal
          title={pickerTarget === 'A' ? 'Choose your language' : 'Choose language'}
          selected={pickerTarget === 'A' ? state.settings.languageA : state.settings.languageB}
          onSelect={(code) => actions.setLanguage(pickerTarget, code)}
          onClose={() => setPickerTarget(null)}
        />
      )}

      {/* Mobile Settings / Install / Security Bottom Sheet */}
      {sheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Duovoice Settings and Security"
        >
          <button
            type="button"
            className="flex-1 w-full cursor-default"
            onClick={() => setSheetOpen(false)}
            aria-label="Close settings backdrop"
          />
          <div className="h-[84dvh] w-full rounded-t-3xl overflow-hidden shadow-2xl bg-white dark:bg-[#141917] flex flex-col">
            <div className="shrink-0 pt-2.5 pb-1 flex justify-center">
              <span className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/25" />
            </div>
            <div className="flex-1 min-h-0">
              <SessionPanel
                key={sheetTab}
                state={state}
                darkMode={darkMode}
                pinConfig={pinConfig}
                initialTab={sheetTab}
                onToggleTheme={() => setDarkMode((prev) => !prev)}
                onToggleSaveHistory={actions.toggleSaveLocalHistory}
                onToggleGlobalMute={actions.toggleGlobalMute}
                onSetProviderMode={actions.setProviderMode}
                onSetVoiceOutputMode={actions.setVoiceOutputMode}
                onSetUseRealMic={(enabled) => void actions.setUseRealMic(enabled)}
                onRequestMic={() => void actions.requestMicPermission()}
                onSetVoiceConsent={actions.setVoiceConsent}
                onSaveVoiceSample={(speaker, blob, sec) =>
                  void actions.saveVoiceSample(speaker, blob, sec)
                }
                onSyncVoiceProfile={(speaker) => void actions.syncVoiceProfileToProxy(speaker)}
                onDeleteVoiceProfile={(speaker) => void actions.deleteVoiceProfile(speaker)}
                onSetNextFault={actions.setNextFault}
                onSetProxyUrl={actions.setProxyBaseUrl}
                onClearChat={actions.clearChat}
                onSetPin={handleSetPin}
                onUpdatePinOptions={handleUpdatePinOptions}
                onRemovePin={handleRemovePin}
                onLockNow={handleLockNow}
                onClose={() => setSheetOpen(false)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function createNotificationSound(scope = window) {
  let context;
  return {
    async unlock() {
      try {
        const Audio = scope.AudioContext || scope.webkitAudioContext;
        if (!Audio) return false;
        if (!context || context.state === 'closed') context = new Audio();
        if (context.state === 'suspended') {
          let timeout;
          try { await Promise.race([context.resume(), new Promise(resolve => { timeout = setTimeout(resolve, 1500); })]); }
          finally { clearTimeout(timeout); }
        }
        return context.state === 'running';
      } catch { return false; }
    },
    play() {
      if (context?.state !== 'running') return false;
      try {
        const oscillator = context.createOscillator(), gain = context.createGain();
        oscillator.connect(gain); gain.connect(context.destination);
        gain.gain.setValueAtTime(.08, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .25);
        oscillator.frequency.value = 650;
        oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
        oscillator.start(); oscillator.stop(context.currentTime + .25);
        return true;
      } catch { return false; }
    },
    close() {
      if (context && context.state !== 'closed') void context.close().catch(() => {});
      context = null;
    },
  };
}

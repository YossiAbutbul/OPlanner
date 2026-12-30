// What Android's back button does in the installed app. Whatever is open
// registers itself here, and back closes the newest one.
type Close = () => void;

const layers: { close: Close }[] = [];

export const addBackLayer = (close: Close): (() => void) => {
  const layer = { close };
  layers.push(layer);
  return () => {
    const i = layers.indexOf(layer);
    if (i >= 0) layers.splice(i, 1);
  };
};

// How long "press again to exit" stands.
export const EXIT_MS = 2500;

// Takes over the back button until the returned function is called. With
// nothing open, `home` goes back to the first screen, or says it's there
// already: then `warn` runs, and a second press within EXIT_MS is left to
// Android, which closes the app. A browser without CloseWatcher keeps its own
// back button.
export const watchBackButton = (home: () => boolean, warn: () => () => void): (() => void) => {
  if (typeof CloseWatcher === "undefined") return () => {};
  let watcher: CloseWatcher | null = null;
  let timer = 0;
  let hideWarning: (() => void) | null = null;

  const arm = () => {
    if (watcher) return;
    window.clearTimeout(timer);
    hideWarning?.();
    hideWarning = null;
    watcher = new CloseWatcher();
    // A watcher hears one press, so each press needs the next one.
    watcher.onclose = () => {
      watcher = null;
      const top = layers[layers.length - 1];
      if (top) top.close();
      else if (!home()) {
        hideWarning = warn();
        timer = window.setTimeout(arm, EXIT_MS);
        return;
      }
      arm();
    };
  };

  arm();
  // Back to using the app: the next press is a first one again.
  document.addEventListener("pointerdown", arm);
  return () => {
    document.removeEventListener("pointerdown", arm);
    window.clearTimeout(timer);
    hideWarning?.();
    watcher?.destroy();
  };
};

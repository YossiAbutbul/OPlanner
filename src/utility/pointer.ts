/** Touch devices, where focusing a field for the user pops the keyboard and
 *  scrolls unexpectedly: let them tap the one they want instead. */
export const isCoarsePointer = (): boolean => window.matchMedia?.("(pointer: coarse)")?.matches ?? false;

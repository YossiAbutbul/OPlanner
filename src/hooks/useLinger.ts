import { createContext, useContext } from "react";

/** From <Linger>: whether whoever opened this still wants it, and how a dialog
 *  says that it's off the screen. */
export const LingerContext = createContext({ open: true, gone: () => {} });
export const useLinger = () => useContext(LingerContext);

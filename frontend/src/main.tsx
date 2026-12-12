import { createRoot } from "react-dom/client";
import { App } from "./App";
import { initTelegram } from "./telegram";
import { installTapSound } from "./sound";
import "@fontsource/rubik/cyrillic-500.css";
import "@fontsource/rubik/latin-500.css";
import "@fontsource/rubik/cyrillic-700.css";
import "@fontsource/rubik/latin-700.css";
import "@fontsource/rubik/cyrillic-900.css";
import "@fontsource/rubik/latin-900.css";
import "./styles.css";
import "./theme.css";

initTelegram();
installTapSound();
createRoot(document.getElementById("root")!).render(<App />);

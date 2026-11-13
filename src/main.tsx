import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import {Provider} from "react-redux";
import {store} from "./store/Store.tsx";
import "./i18n";
import {AppearanceProvider} from "./context/AppearanceContext";
const savedTheme = localStorage.getItem("theme") || "light";

document.documentElement.setAttribute("data-theme", savedTheme);
createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <AppearanceProvider>
            <Provider store={store}>
                <App />
            </Provider>
        </AppearanceProvider>
    </StrictMode>,
)

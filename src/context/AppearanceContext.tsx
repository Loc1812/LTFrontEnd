import {createContext, useContext, useEffect, useState, type ReactNode} from "react";
export type FontSize = "12px" | "16px" | "20px";
export type FontFamily = | "Arial" | "Times New Roman" | "Georgia";
interface AppearanceContextType {
    fontSize: FontSize;
    fontFamily: FontFamily;
    setFontSize: (size: FontSize) => void;
    setFontFamily: (font: FontFamily) => void;
}

const STORAGE_KEY = "app-appearance";
const AppearanceContext = createContext<AppearanceContextType | undefined>(
    undefined
);

const DEFAULT_SIZE: FontSize = "16px";
const DEFAULT_FONT: FontFamily = "Arial";

const VALID_SIZES: FontSize[] = ["12px", "16px", "20px"];
const VALID_FONTS: FontFamily[] = ["Arial", "Times New Roman", "Georgia"];

export function AppearanceProvider({ children }: { children: ReactNode }) {
    const [fontSize, setFontSize] = useState<FontSize>(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            return saved ? JSON.parse(saved).fontSize ?? DEFAULT_SIZE : DEFAULT_SIZE;
        } catch {
            return DEFAULT_SIZE;
        }
    });

    const [fontFamily, setFontFamily] = useState<FontFamily>(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            return saved ? JSON.parse(saved).fontFamily ?? DEFAULT_FONT : DEFAULT_FONT;
        } catch {
            return DEFAULT_FONT;
        }
    });

    useEffect(() => {
        document.documentElement.style.setProperty(
            "--app-font-size",
            fontSize
        );

        document.documentElement.style.setProperty(
            "--app-font-family",
            `"${fontFamily}"`
        );

        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({ fontSize, fontFamily })
        );
    }, [fontSize, fontFamily]);

    return (
        <AppearanceContext.Provider value={{ fontSize, fontFamily, setFontSize, setFontFamily }}>
            {children}
        </AppearanceContext.Provider>
    );
}

export function useAppearance() {
    const context = useContext(AppearanceContext);

    if (!context) {
        throw new Error("useAppearance phải được sử dụng bên trong AppearanceProvider");
    }

    return context;
}

import { useState } from "react";
import { useTranslation } from "react-i18next";
import "../../pages/setting.css";
import {useAppearance, type FontSize, type FontFamily} from "../../context/AppearanceContext";
interface Props {
    onClose: () => void;
}
function SettingDialog({ onClose }: Props) {
    const { t, i18n } = useTranslation();
    const {fontSize, fontFamily, setFontSize, setFontFamily} = useAppearance();
    const [selectedSetting, setSelectedSetting] = useState("general");
    const [language, setLanguage] = useState(
        localStorage.getItem("language") || i18n.resolvedLanguage || "vi"
    );
    const [theme, setTheme] = useState(
        localStorage.getItem("theme") || "light"
    );
    const settingList = [
        { id: "general", label: "general" },
        { id: "account", label: "account" }
    ];
    const handleLanguageChange = (value: string) => {
        setLanguage(value);
        localStorage.setItem("language", value);
        i18n.changeLanguage(value);
    };
    const handleThemeChange = (value: string) => {
        setTheme(value);
        localStorage.setItem("theme", value);
        document.documentElement.setAttribute("data-theme", value);
    };
    return (
        <div className="setting_overlay" onClick={onClose}>
            <div className="setting_dialog" onClick={(event) => event.stopPropagation()}>
                <div className="setting_header">
                    <h2>{t("setting")}</h2>
                    <button type="button" className="setting_close" onClick={onClose}>
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>
                <div className="setting_container">
                    <div className="setting_sidebar">
                        {settingList.map((setting) => (
                            <button key={setting.id} type="button" className={`setting_menu ${selectedSetting === setting.id ? "active" : ""}`}
                                onClick={() => setSelectedSetting(setting.id)}>
                                {t(setting.label)}
                            </button>
                        ))}
                    </div>
                    <div className="setting_content">
                        <h3>{t(selectedSetting)}</h3>
                        {selectedSetting === "general" && (
                            <div className="setting_section">
                                <div className="setting_item">
                                    <div className="setting_item_info">
                                        <h5>Cỡ chữ</h5>
                                        <p>Thay đổi kích thước chữ trong toàn bộ ứng dụng</p>
                                    </div>

                                    <select className="form-select setting_part" value={fontSize} onChange={(event) => setFontSize(event.target.value as FontSize)}>
                                        <option value="12px">12px</option>
                                        <option value="14px">14px</option>
                                        <option value="16px">16px</option>
                                        <option value="18px">18px</option>
                                        <option value="20px">20px</option>
                                    </select>
                                </div>

                                <div className="setting_item">
                                    <div className="setting_item_info">
                                        <h5>Kiểu chữ</h5>
                                        <p>Thay đổi phông chữ trong toàn bộ ứng dụng</p>
                                    </div>

                                    <select className="form-select setting_part" value={fontFamily} onChange={(event) => setFontFamily(event.target.value as FontFamily)}>
                                        <option value="Arial">Arial</option>
                                        <option value="Roboto">Roboto</option>
                                        <option value="Times New Roman">Times New Roman</option>
                                        <option value="Georgia">Georgia</option>
                                    </select>
                                </div>
                                <div className="setting_item">
                                    <div className="setting_item_info">
                                        <h5>{t("language")}</h5>
                                        <p>{t("changeLanguage")}</p>
                                    </div>
                                    <select className="form-select setting_part" value={language}
                                        onChange={
                                            (event) => handleLanguageChange(event.target.value)
                                        }>
                                        <option value="vi">
                                            {t("vietnamese")}
                                        </option>
                                        <option value="en">
                                            {t("english")}
                                        </option>
                                    </select>
                                </div>
                                <div className="setting_item">
                                    <div className="setting_item_info">
                                        <h5>{t("theme")}</h5>
                                        <p>{t("changeTheme")}</p>
                                    </div>
                                    <select className="form-select setting_part" value={theme}
                                        onChange={
                                            (event) => handleThemeChange(event.target.value)
                                        }>
                                        <option value="light">
                                            {t("light")}
                                        </option>
                                        <option value="dark">
                                            {t("dark")}
                                        </option>
                                    </select>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
export default SettingDialog;

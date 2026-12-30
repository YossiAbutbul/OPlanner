import React, { useState } from "react";
import { motion } from "framer-motion";
import Modal from "./Modal";
import { SettingsGroup, SettingsRow } from "./SettingsGroup";
import privacy from "../data/privacy.json";
import { SPRING_SNAPPY } from "../utility/motion";
import "../css/Tabs.css";
import "../css/Settings.css";

type Row = { title: string; text: string; link?: string };

// What's saved and who handles it: Settings > Privacy, and the landing
// page's dialog. The build writes the same text to /privacy (vite.config.ts).
const PrivacyInfo: React.FC = () => {
  const [open, setOpen] = useState(privacy.groups[0].tab);
  return (
    <div className="pv">
      <div className="course-inner-tabs" role="tablist" aria-label="Privacy">
        {privacy.groups.map(({ tab, title }) => (
          <button
            key={tab}
            type="button"
            role="tab"
            title={title}
            aria-selected={open === tab}
            className={`course-inner-tab ${open === tab ? "course-inner-tab-active" : ""}`}
            onClick={() => setOpen(tab)}
          >
            {open === tab && (
              <motion.span layoutId="privacy-thumb" className="course-inner-thumb" transition={SPRING_SNAPPY} />
            )}
            <span className="course-inner-label">{tab}</span>
          </button>
        ))}
      </div>
      <div className="pv-pages">
        {privacy.groups.map(({ tab, title, note, rows }) => (
          <div key={tab} role="tabpanel" aria-label={title} className={open === tab ? "is-shown" : undefined}>
            <SettingsGroup note={note}>
              {rows.map(({ title: name, text, link }: Row) => (
                <SettingsRow key={name} title={name} sub={text}>
                  {link && (
                    <a className="stg-btn" href={link} target="_blank" rel="noreferrer">
                      Open
                    </a>
                  )}
                </SettingsRow>
              ))}
            </SettingsGroup>
          </div>
        ))}
      </div>
    </div>
  );
};

export const PrivacyModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => (
  <Modal isOpen={isOpen} onClose={onClose} title="Privacy">
    <PrivacyInfo />
  </Modal>
);

export default PrivacyInfo;

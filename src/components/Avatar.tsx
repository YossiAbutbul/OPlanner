import React from "react";

// First letters of the first and last name: "Dana Bar Lev" is DL.
const initials = (name: string) => {
  const words = name.trim().split(/\s+/);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters.map((w) => [...w][0] ?? "").join("").toUpperCase();
};

interface Props {
  name: string;
  photo?: string | null;
  className: string;
}

// The profile photo, or initials when there is none.
const Avatar: React.FC<Props> = ({ name, photo, className }) =>
  photo ? (
    <img src={photo} alt="" className={className} referrerPolicy="no-referrer" />
  ) : (
    <span className={`${className} avatar-initials`} aria-hidden="true">
      {initials(name)}
    </span>
  );

export default Avatar;

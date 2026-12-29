/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        midnight: "#030711",
        navy: "#07152B",
        archblue: "#103C80",
        cyan: {
          primary: "#54D6F5",
        },
        heat: {
          yellow: "#FACC15",
          orange: "#F97316",
          crimson: "#DC2626",
        },
        veg: "#22C55E",
      },
      fontFamily: {
        display: ['"Space Grotesk"', "system-ui", "sans-serif"],
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
};

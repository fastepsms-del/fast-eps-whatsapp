import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/app/**/*.{ts,tsx}", "./src/components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Inter", "ui-sans-serif", "system-ui", "Segoe UI", "Roboto", "sans-serif"] },
      boxShadow: { card: "0 1px 2px rgba(16,32,72,0.04), 0 4px 16px rgba(16,32,72,0.06)" },
      colors: {
        brand: {
          50: "#eef5ff",
          100: "#d9e8ff",
          200: "#b8d3ff",
          300: "#85b3ff",
          400: "#4f8cff",
          500: "#2670ff",
          600: "#1558f0",
          700: "#0f45c4",
          800: "#10389a",
          900: "#0d2a6e",
        },
        navy: {
          700: "#14274f",
          800: "#0e1d3d",
          900: "#091530",
          950: "#060e22",
        },
        accent: {
          400: "#34d27b",
          500: "#16a34a",
          600: "#15803d",
        },
      },
    },
  },
  plugins: [],
};

export default config;

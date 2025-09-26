/** @type {import('tailwindcss').Config} */
module.exports = {
    content: [
      "./src/**/*.{js,jsx,ts,tsx}",
      "./popup.html",
      "./App.js", // Scan App.js for Tailwind classes
    ],
    theme: {
      extend: {},
    },
    plugins: [],
  }
  
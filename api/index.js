// Vercel serverless entry point. Routes ALL requests through the Express app.
const { createApp } = require("../src/app");

const app = createApp();

module.exports = app;

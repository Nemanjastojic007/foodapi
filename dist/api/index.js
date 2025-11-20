"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// Import the Express app
// Vercel will handle TypeScript compilation automatically
// This file is used by Vercel to create serverless functions
const index_1 = __importDefault(require("../src/index"));
// Export the Express app as a serverless function for Vercel
exports.default = index_1.default;

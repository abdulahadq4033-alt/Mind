import "dotenv/config";
import mongoose from "mongoose";
import { createApp } from "./app.js";

const PORT = Number(process.env.PORT || 4000);
const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/mind_tasks";

mongoose
  .connect(MONGO_URI)
  .then(() => {
    const app = createApp();
    app.listen(PORT, () => {
      console.log(`MERN Task Manager API listening on http://127.0.0.1:${PORT}`);
    });
  })
  .catch((err) => {
    console.error("MongoDB connection failed:", err);
    process.exit(1);
  });

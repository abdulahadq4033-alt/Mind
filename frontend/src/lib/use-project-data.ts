"use client";

import { useCallback, useEffect, useState } from "react";
import { projectService } from "@/lib/project-service";
import type { Activity, Project } from "@/lib/types";

export function useProjectData(userId: string, activityLimit = 8) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [nextProjects, nextActivity] = await Promise.all([
        projectService.listProjects(userId),
        projectService.listActivity(userId, activityLimit),
      ]);
      setProjects(nextProjects);
      setActivity(nextActivity);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not load your projects from this browser.",
      );
    } finally {
      setLoading(false);
    }
  }, [userId, activityLimit]);

  useEffect(() => {
    void load();
  }, [load]);

  return { projects, activity, loading, error, reload: load };
}

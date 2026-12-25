export type PlanningRequest = {
  projectId: string;
  prompt: string;
};

export type PlanningProposal = {
  title: string;
  summary: string;
};

export type PlanningResult = {
  summary: string;
  proposals: PlanningProposal[];
};

export class ServiceNotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServiceNotConfiguredError";
  }
}

/**
 * Boundary for the future natural-language planning service.
 * The preview deliberately returns no architecture suggestions.
 */
export interface PlanningService {
  refine(request: PlanningRequest): Promise<PlanningResult>;
}

export const planningService: PlanningService = {
  async refine(_request: PlanningRequest): Promise<PlanningResult> {
    await new Promise((resolve) => setTimeout(resolve, 320));
    throw new ServiceNotConfiguredError(
      "Mind planning is not connected in this preview. Your request was not sent.",
    );
  },
};

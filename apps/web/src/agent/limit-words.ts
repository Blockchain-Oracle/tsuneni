// One wording for every limit's wait, in the panel, on the plan card and in the gallery: "Try again in 15 min."
export const waitWords = (retryIn?: number) => (retryIn ? ` Try again in ${Math.max(1, Math.ceil(retryIn / 60))}\u00a0min.` : "");

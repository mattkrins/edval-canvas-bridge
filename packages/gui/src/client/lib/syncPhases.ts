export const phaseColor: Record<string, string> = {
  initializing:   "blue",
  exporting:      "cyan",
  loading:        "violet",
  processing:     "indigo",
  uploading:      "blue",
  pending_review: "yellow",
  complete:       "green",
  error:          "red",
  unavailable:    "gray",
  idle:           "gray",
};

export const phaseLabel: Record<string, string> = {
  initializing:   "Initializing",
  exporting:      "Exporting from Canvas",
  loading:        "Loading data",
  processing:     "Processing resources",
  uploading:      "Uploading to Canvas",
  pending_review: "Awaiting review",
  complete:       "Complete",
  error:          "Error",
  unavailable:    "Unavailable",
  idle:           "Idle",
};

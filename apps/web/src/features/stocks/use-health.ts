import { getHealth } from "@/lib/api";
import { REFRESH_MS } from "./use-quotes";
import { useResource } from "./use-resource";

export const useHealth = () => useResource("health", getHealth, REFRESH_MS);

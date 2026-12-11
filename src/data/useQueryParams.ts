import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ElectionId } from "./model/models";

interface QueryParamState<T> {
  data: T,
  isLoading: boolean,
  failure: Error | null
}

export function useQueryElectionId(): QueryParamState<ElectionId | null> {
  const queryParams = useSearchParams()
  const [state, setState] = useState<QueryParamState<ElectionId | null>>({
    data: null,
    isLoading: true,
    failure: null,
  })

  useEffect(() => {
    const parsedId = queryParams.get("electionId")
    if (parsedId !== undefined && parsedId != null && parsedId.length > 1) {
      setState({ data: parsedId, isLoading: false, failure: null });
    } else {
      setState({ data: null, isLoading: false, failure: Error(`Invalid electionid: ${parsedId}`) });
    }
  }, [queryParams]);

  return state
}

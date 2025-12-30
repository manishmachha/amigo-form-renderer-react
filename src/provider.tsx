import React, { createContext, useContext, useMemo } from "react";
import type { AmigoAuthTokenProvider, AmigoFormConfig } from "./config";

export interface AmigoFormProviderProps {
  config: AmigoFormConfig;
  tokenProvider?: AmigoAuthTokenProvider;
  children: React.ReactNode;
}

export interface AmigoRuntimeConfig {
  config: AmigoFormConfig;
  tokenProvider?: AmigoAuthTokenProvider;
}

const Ctx = createContext<AmigoRuntimeConfig | null>(null);

export function AmigoFormProvider(props: AmigoFormProviderProps) {
  const value = useMemo<AmigoRuntimeConfig>(
    () => ({ config: props.config, tokenProvider: props.tokenProvider }),
    [props.config, props.tokenProvider]
  );
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}

export function useAmigoFormRuntime() {
  return useContext(Ctx);
}

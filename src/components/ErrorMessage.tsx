import { ReactNode } from "react";

export const ErrorMessage: React.FC<{children: ReactNode}> = ({children}) => {
  return <h4 className="text-error flex justify-center">{children}</h4>
};
import { createContext, useContext } from 'react';

export interface FormFieldContextValue {
  id?: string;
  describedBy?: string;
  invalid?: boolean;
}

export const FormFieldContext = createContext<FormFieldContextValue | null>(null);

/** Lecture optionnelle : les composants restent utilisables hors FormField. */
export function useFormField(): FormFieldContextValue {
  return useContext(FormFieldContext) ?? {};
}

import prompts, { PromptObject } from 'prompts';

/**
 * Displays a confirmation prompt to the user.
 * @param message - The message shown in the confirmation prompt.
 * @param options - Optional prompt configuration to override defaults.
 * @returns A promise that resolves to `true` if confirmed, otherwise `false`.
*/
export async function confirm(message: string, options?: Partial<PromptObject>): Promise<boolean> {
    return prompt<boolean>({ type: 'confirm', message, ...options });
}

/**
 * Displays an interactive prompt and returns the user's input.
 * Automatically adds a usage hint for multiselect prompts if none is provided.
 * @typeParam A - The expected return type of the prompt value.
 * @param options - Prompt configuration (excluding the `name` field).
 * @returns A promise that resolves to the user's input value.
*/
export async function prompt<A>(options: Omit<PromptObject, "name">) {
    if (options.type === "multiselect") options.hint = options.hint || "- Space to select. Return to submit\n";
    const answer = await prompts({ ...options, name: 'value' });
    return answer.value as A;
}

// ツールの引数を、そのツールの JSON Schema（inputSchema）に照らして確かめる。知らない名前を見逃すと、「notebookID」のような
// 書き間違いが、指定しなかったのと同じ動きになり、AI も利用者も気付けない。見つけた誤りは 1 回で全部伝える。
// 使っている書き方（type、properties、required、items、enum、anyOf）だけを扱う。

import { type NoteTool, NoteToolError, type ToolArguments } from "./noteTool";
import { textSimilarity } from "./sequenceAlignment";

type Schema = Record<string, unknown>;

// 「もしかして」として挙げる、名前の近さの下限。
const MIN_NAME_SIMILARITY = 0.5;

const TYPE_NAMES: Record<string, string> = { string: "a string", boolean: "true or false", integer: "a whole number", number: "a number", array: "a list", object: "an object", null: "null" };

function isOfType(value: unknown, type: string): boolean {
  switch (type) {
    case "null":
      return value === null;
    case "array":
      return Array.isArray(value);
    case "object":
      return typeof value === "object" && value !== null && !Array.isArray(value);
    case "integer":
      return Number.isInteger(value);
    default:
      return typeof value === type;
  }
}

function closestName(name: string, candidates: string[]): string | null {
  const scored = candidates.map((candidate) => ({ candidate, similarity: textSimilarity(name.toLowerCase(), candidate.toLowerCase()) }));
  const best = scored.sort((left, right) => right.similarity - left.similarity)[0];
  return best && best.similarity >= MIN_NAME_SIMILARITY ? best.candidate : null;
}

// 値が schema に合わない所の、1 つずつの文。name は、文の主語にする引数の名前（ツールの引数の全体なら空）。
export function problemsOf(value: unknown, schema: Schema, name: string): string[] {
  if (Array.isArray(schema.anyOf)) {
    const alternatives = (schema.anyOf as Schema[]).map((alternative) => problemsOf(value, alternative, name));
    return alternatives.some((problems) => problems.length === 0) ? [] : alternatives[0] ?? [];
  }
  const types = schema.type === undefined ? [] : [schema.type].flat() as string[];
  if (types.length > 0 && !types.some((type) => isOfType(value, type))) {
    return [`${name} must be ${types.map((type) => TYPE_NAMES[type] ?? type).join(" or ")}`];
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    return [`${name} must be one of ${schema.enum.map((choice) => JSON.stringify(choice)).join(", ")}`];
  }
  if (Array.isArray(value)) {
    return isSchema(schema.items) ? value.flatMap((item, index) => problemsOf(item, schema.items as Schema, `${name}[${index}]`)) : [];
  }
  return isSchema(schema.properties) && isSchema(value) ? propertyProblems(value, schema, name) : [];
}

function propertyProblems(value: ToolArguments, schema: Schema, name: string): string[] {
  const properties = schema.properties as Record<string, Schema>;
  const nameOf = (property: string) => (name === "" ? property : `${name}.${property}`);
  const missing = ((schema.required as string[] | undefined) ?? []).filter((property) => value[property] === undefined).map((property) => `${nameOf(property)} is required`);
  const others = Object.entries(value).flatMap(([property, propertyValue]) => {
    const propertySchema = properties[property];
    if (propertySchema) {
      return propertyValue === undefined ? [] : problemsOf(propertyValue, propertySchema, nameOf(property));
    }
    const closest = closestName(property, Object.keys(properties));
    return [`there is no argument named ${nameOf(property)}${closest ? ` (did you mean ${nameOf(closest)}?)` : ""}`];
  });
  return [...missing, ...others];
}

function isSchema(value: unknown): value is Schema {
  return isOfType(value, "object");
}

export function withCheckedArguments(tool: NoteTool): NoteTool {
  return {
    ...tool,
    prepare: async (toolArguments) => {
      const problems = problemsOf(toolArguments, tool.inputSchema, "");
      if (problems.length > 0) {
        throw new NoteToolError(problems.join("; "));
      }
      return tool.prepare(toolArguments);
    },
  };
}

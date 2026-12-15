// Gera SQL local para o Diretor executar no editor do Supabase.
import { readFileSync, writeFileSync } from "node:fs";
const [file, target] = process.argv.slice(2);
if (!file || !target) {
  throw Error("Use node tools/restaurar-ficha.mjs ficha.json restaurar.sql");
}
const data = JSON.parse(readFileSync(file, "utf8"));
if (
  data?.format !== "mnemosyne-ficha-v1" || typeof data.name !== "string" ||
  !data.name.trim() || !data.fields || typeof data.fields !== "object" ||
  Array.isArray(data.fields) || !Object.keys(data.fields).length
) throw Error("Arquivo de ficha inválido.");
const encoded = Buffer.from(
  JSON.stringify({ name: data.name, fields: data.fields }),
).toString("base64");
const sql =
  `-- Cria uma cópia independente. O original e seus vínculos permanecem intactos.
do $restore$
declare
 payload json := convert_from(decode('${encoded}','base64'),'UTF8')::json;
 new_id uuid;
 f record;
begin
 insert into public.characters(name) values(left(trim(payload->>'name'),86)||' · Recuperada') returning id into new_id;
 for f in select * from json_each(payload->'fields') loop
   if left(f.key,1)='_' or not coalesce(mesa_private.check_sheet(f.key,f.value::jsonb),false) then
     raise exception 'Campo inválido na ficha. A cópia foi cancelada.';
   end if;
   insert into public.sheet_fields(character_id,field,value) values(new_id,f.key,f.value::jsonb);
 end loop;
end $restore$;
`;
writeFileSync(target, sql, { flag: "wx", mode: 0o600 });

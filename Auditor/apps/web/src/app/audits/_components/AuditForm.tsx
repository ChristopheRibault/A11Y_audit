import { PAGE_TYPES } from '@a11y-auditor/core/store';
import {
  PAGE_TYPE_LABELS,
  type AuditFormFields,
  type AuditFormPage,
  type FieldError,
} from '../../../server/services/index.ts';
import { ADD_PAGE_INTENT } from '../_lib/form-posts.ts';
import { FocusOnMount } from './FocusOnMount.tsx';

interface Props {
  fields: AuditFormFields;
  rows: AuditFormPage[];
  errors: FieldError[];
  aiAvailable: boolean;
  submitLabel: string;
  /** Adresse de l'envoi (Route Handler). */
  action: string;
}

const SUMMARY_ID = 'erreurs';

/** Erreur d'un champ et attributs qui la relient au champ. */
function errorProps(errors: readonly FieldError[], fieldId: string) {
  const error = errors.find((e) => e.fieldId === fieldId);
  return {
    error,
    attributes:
      error === undefined
        ? {}
        : { 'aria-invalid': true as const, 'aria-describedby': `${fieldId}-erreur` },
  };
}

function FieldMessage({
  fieldId,
  error,
}: Readonly<{ fieldId: string; error: FieldError | undefined }>) {
  if (error === undefined) return null;
  return (
    <p id={`${fieldId}-erreur`} className="field-error">
      Erreur : {error.message}
    </p>
  );
}

/**
 * Récapitulatif des erreurs en tête du formulaire, liens vers les champs. Il reçoit le focus au
 * chargement (page rechargée après chaque envoi) : `autofocus` sans JavaScript, `FocusOnMount` avec.
 */
function ErrorSummary({ errors }: Readonly<{ errors: readonly FieldError[] }>) {
  const count = `${errors.length} erreur${errors.length > 1 ? 's' : ''}`;
  return (
    <section
      id={SUMMARY_ID}
      aria-labelledby={`${SUMMARY_ID}-titre`}
      tabIndex={-1}
      // Focus voulu : modèle du récapitulatif d'erreurs (focus sur le récapitulatif après l'envoi).
      // eslint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
    >
      <h2 id={`${SUMMARY_ID}-titre`}>Le formulaire contient {count}</h2>
      <ul>
        {errors.map((error) => (
          <li key={error.fieldId}>
            <a href={`#${error.fieldId}`}>{error.message}</a>
          </li>
        ))}
      </ul>
      <FocusOnMount targetId={SUMMARY_ID} />
    </section>
  );
}

function TextField(
  props: Readonly<{
    id: string;
    label: string;
    value: string;
    errors: readonly FieldError[];
    type?: 'text' | 'url';
    required?: boolean;
    autoComplete?: string;
  }>,
) {
  const { error, attributes } = errorProps(props.errors, props.id);
  return (
    <p className="field">
      <label htmlFor={props.id}>{props.label}</label>
      <input
        id={props.id}
        name={props.id}
        type={props.type ?? 'text'}
        defaultValue={props.value}
        required={props.required}
        autoComplete={props.autoComplete ?? 'off'}
        {...attributes}
      />
      <FieldMessage fieldId={props.id} error={error} />
    </p>
  );
}

function PageRow({
  row,
  index,
  errors,
}: Readonly<{
  row: AuditFormPage;
  index: number;
  errors: readonly FieldError[];
}>) {
  const id = (name: string) => `page-${index}-${name}`;
  const type = errorProps(errors, id('type'));
  return (
    <fieldset>
      <legend>Page {index + 1}</legend>
      <TextField id={id('url')} label="Adresse" type="url" value={row.url} errors={errors} />
      <TextField id={id('label')} label="Libellé (facultatif)" value={row.label} errors={errors} />
      <p className="field">
        <label htmlFor={id('type')}>Type de page</label>
        <select id={id('type')} name={id('type')} defaultValue={row.type} {...type.attributes}>
          {PAGE_TYPES.map((value) => (
            <option key={value} value={value}>
              {PAGE_TYPE_LABELS[value]}
            </option>
          ))}
        </select>
        <FieldMessage fieldId={id('type')} error={type.error} />
      </p>
    </fieldset>
  );
}

/** Formulaire « Nouvel audit » et « Modifier » (spec 5.2, §6.1), sans JavaScript. */
export function AuditForm({
  fields,
  rows,
  errors,
  aiAvailable,
  submitLabel,
  action,
}: Readonly<Props>) {
  return (
    <>
      {errors.length > 0 && <ErrorSummary errors={errors} />}
      <form method="post" action={action}>
        <TextField id="name" label="Nom de l’audit" value={fields.name} errors={errors} required />
        <TextField
          id="auditor"
          label="Auditeur ou auditrice (facultatif)"
          value={fields.auditor}
          errors={errors}
          autoComplete="name"
        />
        <fieldset>
          <legend>Pages de l’échantillon</legend>
          <p>Indiquez au moins une adresse ; les lignes vides sont ignorées. 50 pages au plus.</p>
          {rows.map((row, index) => (
            // Les lignes n'ont pas d'identité propre : leur rang est leur nom de champ.
            <PageRow key={index} row={row} index={index} errors={errors} />
          ))}
          <p>
            <button type="submit" name="intent" value={ADD_PAGE_INTENT} formNoValidate>
              Ajouter une page
            </button>
          </p>
        </fieldset>
        {aiAvailable ? (
          <p className="field">
            <input id="noAi" name="noAi" type="checkbox" defaultChecked={fields.noAi} />{' '}
            <label htmlFor="noAi">Ne pas utiliser l’IA</label>
          </p>
        ) : (
          <p>L’IA n’est pas configurée : l’audit sera fait sans elle.</p>
        )}
        <p>
          <button type="submit">{submitLabel}</button>
        </p>
      </form>
    </>
  );
}

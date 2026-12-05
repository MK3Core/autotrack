import BackButton from './BackButton';
import './FormHeader.css';

/**
 * Back on the left, Save on the right, pinned to the top of the page while it
 * scrolls. Save sits outside the form (linked by `formId`) so it stays in reach
 * with the on-screen keyboard up, where a button at the bottom of a long form
 * would be hidden underneath it.
 */
export default function FormHeader({
  formId,
  saveLabel = 'Save',
  fallback = '/',
}: {
  formId: string;
  saveLabel?: string;
  fallback?: string;
}) {
  return (
    <div className="form-header">
      <BackButton fallback={fallback} />
      <button type="submit" form={formId} className="btn-primary form-header__save">
        {saveLabel}
      </button>
    </div>
  );
}

import { mapBusyText, plusOneLimitedText } from './a11yText';
import { api } from './api';
import { plusOneAnswered, writeOutcome, writeWait } from './mapSave';
import { confirmBody, newRequestId } from './mapWrite';
import { plusOneRequestId } from './plusOnes';

export { plusOneAnswered };

export async function sendPlusOne(reportId: string) {
  return api.mapConfirm(confirmBody(reportId, plusOneRequestId(reportId, newRequestId)));
}

export function plusOneBusyText(error: unknown) {
  return (writeOutcome('confirm', error) === 'limited' ? plusOneLimitedText : mapBusyText)(writeWait(error));
}

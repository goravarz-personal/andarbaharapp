import { Linking, Platform } from 'react-native';
import { notify } from './dialog';

/** Where the web app lives. The phone apps have to be told; a browser is there already. */
const WEB_APP = Platform.OS === 'web' ? '' : 'https://aadarbahar-app.onrender.com';

export async function openPrivacyPolicy(): Promise<void> {
  const url = `${WEB_APP}/privacy.html`;
  try {
    await Linking.openURL(url);
  } catch {
    notify('Could not open the page', `It is at ${url}`);
  }
}

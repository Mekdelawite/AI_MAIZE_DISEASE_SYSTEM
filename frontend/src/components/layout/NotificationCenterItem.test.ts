import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FarmerNotification } from '../../services/notificationService';
import { NotificationCenterItem } from './NotificationCenterItem';

const notification: FarmerNotification = {
  id: 12,
  title: 'Possible Maize Disease Outbreak',
  message: 'Possible Common Rust outbreak in Kebele 04: 3 distinct farmers reported it during the past 7 days. Please investigate the kebele and verify the reports.',
  region: 'Amhara',
  notification_type: 'possible_outbreak_alert',
  is_read: false,
  created_at: '2026-12-31T10:15:00Z',
};

describe('NotificationCenterItem', () => {
  it('renders possible-outbreak details, warning icon, timestamp, and unread state', () => {
    const markup = renderToStaticMarkup(
      React.createElement(NotificationCenterItem, {
        item: notification,
        categoryLabel: 'Possible disease outbreak',
        readLabel: 'Read',
        unreadLabel: 'Unread',
        openLabel: 'Open',
        formattedDate: 'Dec 31, 2026, 10:15 AM',
        onClick: () => undefined,
      }),
    );

    expect(markup).toContain('Possible Maize Disease Outbreak');
    expect(markup).toContain('Common Rust');
    expect(markup).toContain('Kebele 04');
    expect(markup).toContain('3 distinct farmers');
    expect(markup).toContain('past 7 days');
    expect(markup).toContain('Please investigate');
    expect(markup).toContain('Dec 31, 2026, 10:15 AM');
    expect(markup).toContain('Unread');
    expect(markup).toContain('lucide-shield-alert');
  });

  it('renders Amharic notification text and read status', () => {
    const markup = renderToStaticMarkup(
      React.createElement(NotificationCenterItem, {
        item: {
          ...notification,
          title: 'ሊኖር የሚችል የበቆሎ በሽታ ወረርሽኝ',
          message: 'በኬበሌ 04 ውስጥ 3 የተለያዩ ገበሬዎች ባለፉት 7 ቀናት ሪፖርት አድርገዋል።',
          is_read: true,
        },
        categoryLabel: 'ሊኖር የሚችል የበሽታ ወረርሽኝ',
        readLabel: 'ተነብቧል',
        unreadLabel: 'ያልተነበበ',
        openLabel: 'ክፈት',
        formattedDate: 'ታህሳስ 31, 2026',
        onClick: () => undefined,
      }),
    );

    expect(markup).toContain('ሊኖር የሚችል የበቆሎ በሽታ ወረርሽኝ');
    expect(markup).toContain('ባለፉት 7 ቀናት');
    expect(markup).toContain('ተነብቧል');
    expect(markup).toContain('lucide-shield-alert');
  });
});

import {
  invalidateReadProgressQueries,
  markBookReadState,
  markBooksReadState,
} from '@/sync/bookReadStatus';

function makeBook(id: string, pagesCount = 24) {
  return {
    id,
    media: {
      status: 'READY',
      mediaType: 'application/zip',
      pagesCount,
      comment: '',
    },
  };
}

describe('bookReadStatus', () => {
  test('marks a single book as read using its last page and updates offline snapshot', async () => {
    const updateReadProgress = jest.fn(async () => undefined);
    const deleteReadProgress = jest.fn(async () => undefined);
    const updateOfflineRecord = jest.fn();

    await markBookReadState(
      { updateReadProgress, deleteReadProgress },
      makeBook('book-1', 192),
      true,
      { updateOfflineRecord }
    );

    expect(updateReadProgress).toHaveBeenCalledWith('book-1', {
      page: 192,
      completed: true,
    });
    expect(deleteReadProgress).not.toHaveBeenCalled();
    expect(updateOfflineRecord).toHaveBeenCalledWith('book-1', 192, true);
  });

  test('marks a single book as unread via deleteReadProgress and resets offline snapshot', async () => {
    const updateReadProgress = jest.fn(async () => undefined);
    const deleteReadProgress = jest.fn(async () => undefined);
    const updateOfflineRecord = jest.fn();

    await markBookReadState(
      { updateReadProgress, deleteReadProgress },
      makeBook('book-2', 40),
      false,
      { updateOfflineRecord }
    );

    expect(deleteReadProgress).toHaveBeenCalledWith('book-2');
    expect(updateReadProgress).not.toHaveBeenCalled();
    expect(updateOfflineRecord).toHaveBeenCalledWith('book-2', 0, false);
  });

  test('batch marks multiple books and reports partial failures cleanly', async () => {
    const updateReadProgress = jest.fn(async (id: string) => {
      if (id === 'b2') throw new Error('Network error');
    });
    const deleteReadProgress = jest.fn(async () => undefined);

    const res = await markBooksReadState(
      { updateReadProgress, deleteReadProgress },
      [makeBook('b1', 20), makeBook('b2', 30), makeBook('b3', 40)],
      true,
      { concurrency: 2 }
    );

    expect(res).toEqual({ succeeded: 2, failed: 1 });
    expect(updateReadProgress).toHaveBeenCalledTimes(3);
  });

  test('invalidateReadProgressQueries invalidates all affected caches', async () => {
    const invalidateQueries = jest.fn(
      async (_filters: { queryKey: string[] }) => undefined
    );
    await invalidateReadProgressQueries({ invalidateQueries });

    const keys = invalidateQueries.mock.calls.map((call) => call[0].queryKey[0]);
    expect(keys).toEqual(
      expect.arrayContaining([
        'seriesDetail',
        'seriesBooks',
        'series',
        'readListBooks',
        'book',
        'keepReading',
        'onDeck',
      ])
    );
  });
});

export type ReadingDirection =
  | 'LEFT_TO_RIGHT'
  | 'RIGHT_TO_LEFT'
  | 'VERTICAL'
  | 'WEBTOON'
  | '';

export type ReadStatus = 'UNREAD' | 'IN_PROGRESS' | 'READ';

export interface PageResponse<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
  first: boolean;
  last: boolean;
  empty: boolean;
  numberOfElements: number;
}

export interface UserDto {
  id: string;
  email: string;
  roles: string[];
  sharedAllLibraries: boolean;
  sharedLibrariesIds: string[];
}

export interface LibraryDto {
  id: string;
  name: string;
  root: string;
  unavailable?: boolean;
}

export interface ReadProgressDto {
  page: number;
  completed: boolean;
  readDate: string;
  created: string;
  lastModified: string;
  deviceId?: string;
  deviceName?: string;
}

export interface AuthorDto {
  name: string;
  role: string;
}

export interface BookMetadataDto {
  title: string;
  titleLock?: boolean;
  summary: string;
  number: string;
  numberSort: number;
  releaseDate: string | null;
  authors: AuthorDto[];
  tags: string[];
  created?: string;
  lastModified?: string;
}

export interface MediaDto {
  status: string;
  mediaType: string;
  pagesCount: number;
  comment: string;
  mediaProfile?: string;
}

export interface BookDto {
  id: string;
  seriesId: string;
  seriesTitle: string;
  libraryId: string;
  name: string;
  url: string;
  number: number;
  created: string;
  lastModified: string;
  fileLastModified: string;
  sizeBytes: number;
  size: string;
  media: MediaDto;
  metadata: BookMetadataDto;
  readProgress: ReadProgressDto | null;
  deleted?: boolean;
}

export interface SeriesMetadataDto {
  status: string;
  title: string;
  titleSort: string;
  summary: string;
  readingDirection: ReadingDirection;
  publisher: string;
  ageRating: number | null;
  language: string;
  genres: string[];
  tags: string[];
  totalBookCount: number | null;
}

export interface BooksMetadataAggregationDto {
  authors: AuthorDto[];
  tags: string[];
  releaseDate: string | null;
  summary: string;
  summaryNumber: string;
}

export interface SeriesDto {
  id: string;
  libraryId: string;
  name: string;
  url: string;
  created: string;
  lastModified: string;
  fileLastModified: string;
  booksCount: number;
  booksReadCount: number;
  booksUnreadCount: number;
  booksInProgressCount: number;
  metadata: SeriesMetadataDto;
  booksMetadata?: BooksMetadataAggregationDto;
  deleted?: boolean;
}

export interface PageDto {
  number: number;
  fileName: string;
  mediaType: string;
  width: number | null;
  height: number | null;
  sizeBytes?: number;
  size?: string;
}

export interface CollectionDto {
  id: string;
  name: string;
  ordered: boolean;
  seriesIds: string[];
  createdDate: string;
  lastModifiedDate: string;
  filtered?: boolean;
}

export interface ReadListDto {
  id: string;
  name: string;
  summary: string;
  ordered: boolean;
  bookIds: string[];
  createdDate: string;
  lastModifiedDate: string;
  filtered?: boolean;
}

export interface ReadProgressUpdateRequest {
  page?: number;
  completed?: boolean;
}

export interface SeriesListParams {
  libraryId?: string;
  readStatus?: ReadStatus[];
  search?: string;
  page?: number;
  size?: number;
  sort?: string;
}

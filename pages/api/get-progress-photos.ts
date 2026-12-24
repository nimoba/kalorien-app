import type { NextApiRequest, NextApiResponse } from "next";
import { google, type drive_v3 } from "googleapis";
import { getAuthenticatedClient, handleAuthError } from "../../utils/google-oauth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    // Get authenticated OAuth client with automatic token refresh
    const oauth2Client = await getAuthenticatedClient(req, res);
    
    if (!oauth2Client) {
      return handleAuthError(res, 'Authentication failed. Please login again.');
    }

    const drive = google.drive({ version: "v3", auth: oauth2Client });

    // First, find or create the Fortschrittsbilder folder (same as upload API)
    const folderQuery = "name='Fortschrittsbilder' and mimeType='application/vnd.google-apps.folder' and trashed=false";
    const folderResponse = await drive.files.list({
      q: folderQuery,
      fields: 'files(id, name)',
      spaces: 'drive',
    });

    if (!folderResponse.data.files || folderResponse.data.files.length === 0) {
      return res.status(200).json({ photos: [] });
    }

    const folderId = folderResponse.data.files[0].id;

    // Only the list. The browser loads each picture on its own through /api/progress-photo
    const photos: { id: string; pose: string; timestamp: string; name: string }[] = [];
    let pageToken: string | undefined;
    do {
      const { data }: { data: drive_v3.Schema$FileList } = await drive.files.list({
        q: `'${folderId}' in parents and (mimeType contains 'image/') and trashed=false`,
        fields: 'nextPageToken, files(id, name, createdTime)',
        orderBy: 'createdTime desc',
        pageSize: 100,
        pageToken,
      });
      for (const file of data.files ?? []) {
        if (!file.id || !file.createdTime) continue;
        // Pose from the file name, e.g. "31-12-2024_23-59-59_vorn.jpg"
        const pose = file.name?.match(/_([a-z]+)\.(jpg|jpeg|png)$/i)?.[1] ?? 'unknown';
        photos.push({ id: file.id, pose, timestamp: file.createdTime, name: file.name ?? '' });
      }
      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);

    res.status(200).json({ photos });
  } catch (error) {
    console.error('Error fetching photos from Google Drive:', error);
    
    // Check for various auth/permission errors
    const errorMessage = error instanceof Error ? error.message : '';
    
    if (errorMessage.includes('invalid_grant') || 
        errorMessage.includes('Token has been expired or revoked')) {
      return handleAuthError(res, 'Google authentication expired. Please login again.');
    }
    
    if (errorMessage.includes('Insufficient Permission') || 
        errorMessage.includes('insufficient authentication scopes')) {
      // Need to re-authenticate with proper permissions
      return handleAuthError(res, 'Insufficient permissions. Please re-authorize the app with Google Drive access.');
    }
    
    res.status(500).json({ 
      error: 'Failed to fetch photos from Google Drive',
      details: error instanceof Error ? error.message : 'Unknown error',
      stack: process.env.NODE_ENV === 'development' ? (error as Error).stack : undefined
    });
  }
}
# OmniPlayr

OmniPlayr is a self-hosted music player. Plugins connect your music sources, and you can play them through the same web app on your computer or phone.

![Illustration of the OmniPlayr player](frontend/src/assets/images/releases/player.svg)

## Getting started

You'll need [Docker](https://docs.docker.com/get-docker/) with Docker Compose, Git, and Python 3.12 or newer.

```sh
git clone https://github.com/OmniPlayr/OmniPlayr-server.git
cd OmniPlayr-server
python3 setup.py
```

The setup script opens a wizard. Once it finishes, go to [localhost:8223](http://localhost:8223).

You can also start an existing Docker Compose setup directly.

```sh
docker compose up -d
```

## Release notes

The [changelog](frontend/src/CHANGELOG.md) has the highlights for the next main release. The release workflow publishes it to GitHub, and the app uses the notes for the version you have installed. Look for **What's new** in Settings → About.

When preparing a release, give the changelog a title and a short intro, then use a section for each change worth calling out. The workflow adds the version from the build.

## Where things live

- `frontend/` contains the web player and settings.
- `backend/` runs the API and streaming backend.
- `setup/` contains the setup wizard and its helpers.
- `db/` is created by Docker for PostgreSQL data.

## Contributing

OmniPlayr is still in development. Issues and pull requests are welcome. If you're writing a frontend plugin, see how to [add track actions](https://omniplayr.wokki20.nl/docs/plugins/building/frontend/ui.html#adding-a-track-action) to the mobile player and desktop InfoBar.

## License

[MIT](LICENSE)

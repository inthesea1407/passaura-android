#!/usr/bin/env sh
# AIDE / Termux launcher for the locally installed Gradle 8.9 + JDK 17.
# This project intentionally uses the device's installed Gradle because the
# standard wrapper JAR is not bundled in this source archive.
set -eu
export JAVA_HOME="/opt/java/jdk-17.0.20.1+1"
export GRADLE_HOME="/opt/gradle/gradle-8.9"
export PATH="$JAVA_HOME/bin:$GRADLE_HOME/bin:$PATH"

if [ ! -x "$JAVA_HOME/bin/java" ]; then
    echo "PassAura build error: Java 17 not found at $JAVA_HOME" >&2
    exit 127
fi
if [ ! -x "$GRADLE_HOME/bin/gradle" ]; then
    echo "PassAura build error: Gradle 8.9 not found at $GRADLE_HOME" >&2
    exit 127
fi

DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec "$GRADLE_HOME/bin/gradle" --project-dir "$DIR" "$@"
